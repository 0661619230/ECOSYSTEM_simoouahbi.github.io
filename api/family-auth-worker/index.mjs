const STATE_COOKIE = 'simo_family_oauth_state';
const SESSION_COOKIE = 'simo_family_session';
const STATE_MAX_AGE_SECONDS = 10 * 60;
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const PROTECTED_USERS_PATH = '/protectedUSERS_root_path_secure/';
const PARENT_ORIGIN = 'https://simoouahbi.github.io';
const FAMILY_GITHUB_LOGINS = new Set([
  'simoouahbi',
  'noaouahbi',
  'adamghaliouahbi',
  'khadijachahmoud',
]);
const FAMILY_ACCESS_BY_ORIGIN = new Map([
  [PARENT_ORIGIN, FAMILY_GITHUB_LOGINS],
  ['https://noaouahbi.github.io', FAMILY_GITHUB_LOGINS],
  ['https://adamghaliouahbi.github.io', FAMILY_GITHUB_LOGINS],
]);

function jsonResponse(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

function redirectResponse(location, cookies = []) {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    Location: location,
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}

function readCookie(request, name) {
  for (const cookie of (request.headers.get('Cookie') ?? '').split(';')) {
    const separator = cookie.indexOf('=');
    if (separator >= 0 && cookie.slice(0, separator).trim() === name) {
      return cookie.slice(separator + 1).trim();
    }
  }
  return null;
}

function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function hashToken(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function readConfiguration(env) {
  const clientId = env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = env.GITHUB_CLIENT_SECRET?.trim();
  const callbackValue = env.GITHUB_CALLBACK_URL?.trim();
  if (!clientId || !clientSecret || !callbackValue) return null;

  const callbackUrl = new URL(callbackValue);
  if (callbackUrl.protocol !== 'https:' || callbackUrl.pathname !== '/auth/github/callback'
    || callbackUrl.search || callbackUrl.hash) {
    throw new Error('GITHUB_CALLBACK_URL must be an HTTPS URL ending in /auth/github/callback.');
  }

  return { callbackUrl, clientId, clientSecret };
}

function isAllowedOrigin(origin) {
  return Boolean(origin && FAMILY_ACCESS_BY_ORIGIN.has(origin));
}

function addCorsHeaders(response, request) {
  const origin = request.headers.get('Origin');
  if (!isAllowedOrigin(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Vary', 'Origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function cookieAttributes(path, maxAge, sameSite) {
  return `Path=${path}; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAge}; Secure`;
}

function stateCookie(state, maxAge = STATE_MAX_AGE_SECONDS) {
  return `${STATE_COOKIE}=${state}; ${cookieAttributes('/auth/github/callback', maxAge, 'Lax')}`;
}

function sessionCookie(token, maxAge = SESSION_MAX_AGE_SECONDS) {
  return `${SESSION_COOKIE}=${token}; ${cookieAttributes('/', maxAge, 'None')}`;
}

function clearStateCookie() {
  return stateCookie('', 0);
}

function clearSessionCookie() {
  return sessionCookie('', 0);
}

function safeReturnUrl(value) {
  const fallback = new URL(PROTECTED_USERS_PATH, PARENT_ORIGIN).toString();
  if (!value) return fallback;
  try {
    const url = new URL(value, PARENT_ORIGIN);
    if (
      !FAMILY_ACCESS_BY_ORIGIN.has(url.origin)
      || url.pathname !== PROTECTED_USERS_PATH
      || url.search
      || url.hash
      || url.username
      || url.password
    ) {
      return fallback;
    }
    return url.toString();
  } catch {
    return fallback;
  }
}

export function isAllowedGitHubLogin(username, returnUrl) {
  if (typeof username !== 'string' || typeof returnUrl !== 'string') return false;
  try {
    const allowedLogins = FAMILY_ACCESS_BY_ORIGIN.get(new URL(returnUrl).origin);
    return Boolean(allowedLogins?.has(username.trim().toLowerCase()));
  } catch {
    return false;
  }
}

function protectedUsersUrl(returnUrl, authStatus) {
  const url = new URL(returnUrl);
  if (authStatus) url.searchParams.set('auth', authStatus);
  return url.toString();
}

function parseGitHubProfile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (!Number.isSafeInteger(value.id) || value.id < 1) return null;
  if (typeof value.login !== 'string' || typeof value.html_url !== 'string') return null;
  if (value.name !== undefined && value.name !== null && typeof value.name !== 'string') return null;
  if (value.email !== undefined && value.email !== null && typeof value.email !== 'string') return null;
  if (value.avatar_url !== undefined && value.avatar_url !== null && typeof value.avatar_url !== 'string') return null;
  try {
    if (new URL(value.html_url).origin !== 'https://github.com') return null;
    if (value.avatar_url && new URL(value.avatar_url).protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return {
    githubId: String(value.id),
    username: value.login,
    displayName: typeof value.name === 'string' ? value.name : null,
    email: typeof value.email === 'string' ? value.email : null,
    avatarUrl: typeof value.avatar_url === 'string' ? value.avatar_url : null,
    profileUrl: value.html_url,
  };
}

async function startGitHubLogin(request, env, configuration) {
  const state = randomToken();
  const stateHash = await hashToken(state);
  const now = Date.now();
  const returnUrl = safeReturnUrl(new URL(request.url).searchParams.get('return_to'));
  await env.AUTH_DB.prepare('DELETE FROM oauth_states WHERE expires_at <= ?').bind(now).run();
  await env.AUTH_DB.prepare(
    'INSERT INTO oauth_states (state_hash, return_url, expires_at) VALUES (?, ?, ?)',
  ).bind(stateHash, returnUrl, now + STATE_MAX_AGE_SECONDS * 1000).run();

  const authorizationUrl = new URL('https://github.com/login/oauth/authorize');
  authorizationUrl.searchParams.set('client_id', configuration.clientId);
  authorizationUrl.searchParams.set('redirect_uri', configuration.callbackUrl.toString());
  authorizationUrl.searchParams.set('scope', 'read:user');
  authorizationUrl.searchParams.set('state', state);
  return redirectResponse(authorizationUrl.toString(), [stateCookie(state)]);
}

async function completeGitHubLogin(request, env, configuration) {
  const callbackUrl = new URL(request.url);
  const state = callbackUrl.searchParams.get('state');
  const savedState = readCookie(request, STATE_COOKIE);
  if (!constantTimeEqual(savedState, state)) {
    return redirectResponse(
      protectedUsersUrl(safeReturnUrl(null), 'invalid_state'),
      [clearStateCookie()],
    );
  }

  const stateHash = await hashToken(state);
  const now = Date.now();
  const stateRecord = await env.AUTH_DB.prepare(
    'SELECT return_url FROM oauth_states WHERE state_hash = ? AND expires_at > ?',
  ).bind(stateHash, now).first();
  await env.AUTH_DB.prepare('DELETE FROM oauth_states WHERE state_hash = ?').bind(stateHash).run();
  if (!stateRecord) {
    return redirectResponse(
      protectedUsersUrl(safeReturnUrl(null), 'invalid_state'),
      [clearStateCookie()],
    );
  }

  const returnUrl = safeReturnUrl(stateRecord.return_url);
  if (callbackUrl.searchParams.has('error') || !callbackUrl.searchParams.get('code')) {
    const authStatus = callbackUrl.searchParams.get('error') === 'access_denied'
      ? 'access_denied'
      : 'github_cancelled';
    return redirectResponse(protectedUsersUrl(returnUrl, authStatus), [clearStateCookie()]);
  }

  const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'Simoouahbi-Family-Auth',
    },
    body: JSON.stringify({
      client_id: configuration.clientId,
      client_secret: configuration.clientSecret,
      code: callbackUrl.searchParams.get('code'),
      redirect_uri: configuration.callbackUrl.toString(),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!tokenResponse.ok) {
    console.error(`GitHub token exchange failed with status ${tokenResponse.status}.`);
    return redirectResponse(protectedUsersUrl(returnUrl, 'github_login_failed'), [clearStateCookie()]);
  }

  const tokenPayload = await tokenResponse.json();
  const accessToken = tokenPayload && typeof tokenPayload.access_token === 'string'
    ? tokenPayload.access_token
    : null;
  if (!accessToken) {
    console.error('GitHub token exchange did not return an access token.');
    return redirectResponse(protectedUsersUrl(returnUrl, 'github_login_failed'), [clearStateCookie()]);
  }

  const profileResponse = await fetch('https://api.github.com/user', {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': 'Simoouahbi-Family-Auth',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!profileResponse.ok) {
    console.error(`GitHub profile request failed with status ${profileResponse.status}.`);
    return redirectResponse(protectedUsersUrl(returnUrl, 'github_login_failed'), [clearStateCookie()]);
  }

  const identity = parseGitHubProfile(await profileResponse.json());
  if (!identity) {
    console.error('GitHub returned an invalid user profile.');
    return redirectResponse(protectedUsersUrl(returnUrl, 'github_login_failed'), [clearStateCookie()]);
  }
  if (!isAllowedGitHubLogin(identity.username, returnUrl)) {
    return redirectResponse(protectedUsersUrl(returnUrl, 'not_authorized'), [clearStateCookie()]);
  }

  const nowIso = new Date().toISOString();
  await env.AUTH_DB.prepare(`
    INSERT INTO protected_users (
      id, github_id, username, display_name, email, avatar_url, profile_url, created_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(github_id) DO UPDATE SET
      username = excluded.username,
      display_name = excluded.display_name,
      email = excluded.email,
      avatar_url = excluded.avatar_url,
      profile_url = excluded.profile_url,
      last_login_at = excluded.last_login_at
  `).bind(
    crypto.randomUUID(),
    identity.githubId,
    identity.username,
    identity.displayName,
    identity.email,
    identity.avatarUrl,
    identity.profileUrl,
    nowIso,
    nowIso,
  ).run();

  const user = await env.AUTH_DB.prepare(
    'SELECT id FROM protected_users WHERE github_id = ?',
  ).bind(identity.githubId).first();
  if (!user?.id) throw new Error('The GitHub user record could not be loaded after sign-in.');

  const previousSession = readCookie(request, SESSION_COOKIE);
  if (previousSession) {
    await env.AUTH_DB.prepare('DELETE FROM protected_user_sessions WHERE token_hash = ?')
      .bind(await hashToken(previousSession))
      .run();
  }

  const sessionToken = randomToken();
  const expiresAt = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;
  await env.AUTH_DB.prepare('DELETE FROM protected_user_sessions WHERE expires_at <= ?').bind(Date.now()).run();
  await env.AUTH_DB.prepare(
    'INSERT INTO protected_user_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).bind(await hashToken(sessionToken), user.id, expiresAt, Date.now()).run();

  return redirectResponse(protectedUsersUrl(returnUrl), [
    clearStateCookie(),
    sessionCookie(sessionToken),
  ]);
}

async function getCurrentUser(request, env) {
  const sessionToken = readCookie(request, SESSION_COOKIE);
  if (!sessionToken) return jsonResponse(401, { error: 'Authentication required.' });

  const session = await env.AUTH_DB.prepare(`
    SELECT
      s.expires_at,
      u.id,
      u.github_id,
      u.username,
      u.display_name,
      u.email,
      u.avatar_url,
      u.profile_url,
      u.created_at,
      u.last_login_at
    FROM protected_user_sessions s
    JOIN protected_users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).bind(await hashToken(sessionToken)).first();

  if (!session || session.expires_at <= Date.now()) {
    if (session) {
      await env.AUTH_DB.prepare('DELETE FROM protected_user_sessions WHERE token_hash = ?')
        .bind(await hashToken(sessionToken))
        .run();
    }
    return jsonResponse(401, { error: 'Your session has expired. Sign in again.' }, {
      'Set-Cookie': clearSessionCookie(),
    });
  }

  return jsonResponse(200, {
    user: {
      id: session.id,
      githubId: session.github_id,
      username: session.username,
      displayName: session.display_name,
      email: session.email,
      avatarUrl: session.avatar_url,
      profileUrl: session.profile_url,
      createdAt: session.created_at,
      lastLoginAt: session.last_login_at,
    },
  });
}

async function logout(request, env) {
  if (!isAllowedOrigin(request.headers.get('Origin'))) {
    return jsonResponse(403, { error: 'This origin is not allowed.' });
  }
  const sessionToken = readCookie(request, SESSION_COOKIE);
  if (sessionToken) {
    await env.AUTH_DB.prepare('DELETE FROM protected_user_sessions WHERE token_hash = ?')
      .bind(await hashToken(sessionToken))
      .run();
  }
  return jsonResponse(200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
}

function corsPreflight(request) {
  const origin = request.headers.get('Origin');
  if (!isAllowedOrigin(origin)) return jsonResponse(403, { error: 'This origin is not allowed.' });
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Accept, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin',
    },
  });
}

export async function handleRequest(request, env) {
  let configuration = null;
  try {
    configuration = readConfiguration(env);
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === 'OPTIONS' && path.startsWith('/api/')) return corsPreflight(request);

    let response;
    if (request.method === 'GET' && path === '/healthz') {
      await env.AUTH_DB.prepare('SELECT 1 AS ok').first();
      response = jsonResponse(200, { status: 'ok', databaseProvider: 'cloudflare-d1' });
    } else if (request.method === 'GET' && path === '/auth/github') {
      response = configuration
        ? await startGitHubLogin(request, env, configuration)
        : jsonResponse(503, { error: 'GitHub sign-in is not configured on this Worker.' });
    } else if (request.method === 'GET' && path === '/auth/github/callback') {
      response = configuration
        ? await completeGitHubLogin(request, env, configuration)
        : jsonResponse(503, { error: 'GitHub sign-in is not configured on this Worker.' });
    } else if (request.method === 'GET' && path === '/api/auth/me') {
      response = configuration
        ? await getCurrentUser(request, env)
        : jsonResponse(503, { error: 'GitHub sign-in is not configured on this Worker.' });
    } else if (request.method === 'POST' && path === '/api/auth/logout') {
      response = configuration
        ? await logout(request, env)
        : jsonResponse(503, { error: 'GitHub sign-in is not configured on this Worker.' });
    } else {
      response = jsonResponse(404, { error: 'Not found.' });
    }

    return path.startsWith('/api/') ? addCorsHeaders(response, request) : response;
  } catch (error) {
    console.error(
      'Simoouahbi family auth Worker request failed.',
      error instanceof Error ? error.message : 'Unknown error.',
    );
    const response = jsonResponse(500, { error: 'The authentication service encountered an internal error.' });
    return new URL(request.url).pathname.startsWith('/api/')
      ? addCorsHeaders(response, request)
      : response;
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
