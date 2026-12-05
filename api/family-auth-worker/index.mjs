const STATE_COOKIE = 'simo_family_oauth_state';
const SESSION_COOKIE = 'simo_family_session';
const STATE_MAX_AGE_SECONDS = 10 * 60;
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const PROTECTED_USERS_PATH = '/protectedUSERS_root_path_secure/';
const PARENT_ORIGIN = 'https://simoouahbi.github.io';
const NOA_ORIGIN = 'https://noaouahbi.github.io';
const ADAM_ORIGIN = 'https://adamghaliouahbi.github.io';
const PROJECT_SITE_RETURN_URL = 'https://simoouahbighalinoa.github.io/0661619230.github.io/';
const SITE_OWNER_BY_ORIGIN = new Map([
  ['https://adaligo.github.io', 'ADALIGO'],
  [ADAM_ORIGIN, 'ADAMGHALIOUAHBI'],
  ['https://brandysocialsae.github.io', 'brandysocialsae'],
  ['https://khadijachahmoud.github.io', 'KhadijaChahmoud'],
  ['https://khadijadaughter.github.io', 'KhadijaDaughter'],
  ['https://khadijason.github.io', 'khadijaSon'],
  ['https://marociasong.github.io', 'Marociasong'],
  [NOA_ORIGIN, 'NoaOuahbi'],
  [PARENT_ORIGIN, 'simoouahbi'],
  ['https://simoouahbighalinoa.github.io', 'simoouahbiGHALINOA'],
]);
const SOCIAL_GITHUB_LOGINS = new Set(
  Array.from(SITE_OWNER_BY_ORIGIN.values(), (login) => login.toLowerCase()),
);
const FAMILY_GITHUB_LOGINS = new Set(['simoouahbi', 'noaouahbi', 'adamghaliouahbi']);
const ALLOWED_GITHUB_LOGINS_BY_ORIGIN = new Map(
  Array.from(SITE_OWNER_BY_ORIGIN.keys(), (origin) => [
    origin,
    origin === PARENT_ORIGIN
      ? new Set(['simoouahbi'])
      : [NOA_ORIGIN, ADAM_ORIGIN].includes(origin)
        ? FAMILY_GITHUB_LOGINS
        : SOCIAL_GITHUB_LOGINS,
  ]),
);
const SAFE_RETURN_PATHS = new Set(['/', PROTECTED_USERS_PATH]);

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
  return Boolean(origin && ALLOWED_GITHUB_LOGINS_BY_ORIGIN.has(origin));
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
      !ALLOWED_GITHUB_LOGINS_BY_ORIGIN.has(url.origin)
      || (!SAFE_RETURN_PATHS.has(url.pathname) && url.toString() !== PROJECT_SITE_RETURN_URL)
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
    const allowedLogins = ALLOWED_GITHUB_LOGINS_BY_ORIGIN.get(new URL(returnUrl).origin);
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

async function getSessionUser(request, env) {
  const sessionToken = readCookie(request, SESSION_COOKIE);
  if (!sessionToken) return { user: null, expired: false };

  const tokenHash = await hashToken(sessionToken);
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
  `).bind(tokenHash).first();

  if (!session || session.expires_at <= Date.now()) {
    if (session) await env.AUTH_DB.prepare(
      'DELETE FROM protected_user_sessions WHERE token_hash = ?',
    ).bind(tokenHash).run();
    return { user: null, expired: Boolean(session) };
  }

  if (!isAllowedGitHubLogin(session.username, request.headers.get('Origin') ?? '')) {
    return { user: null, expired: false };
  }

  return {
    expired: false,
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
  };
}

function unauthorizedSession(expired = false) {
  return jsonResponse(401, {
    error: expired ? 'Your session has expired. Sign in again.' : 'Authentication required.',
  }, expired ? { 'Set-Cookie': clearSessionCookie() } : {});
}

async function getCurrentUser(request, env) {
  const { user, expired } = await getSessionUser(request, env);
  if (!user) return unauthorizedSession(expired);
  return jsonResponse(200, { user });
}

function publicProfile(user) {
  return {
    username: user.username,
    displayName: user.display_name,
    avatarUrl: user.avatar_url,
    profileUrl: user.profile_url,
  };
}

async function getSocialOverview(request, env) {
  const origin = request.headers.get('Origin');
  const targetLogin = SITE_OWNER_BY_ORIGIN.get(origin);
  if (!targetLogin) return jsonResponse(403, { error: 'This site is not registered for social follows.' });

  const target = await env.AUTH_DB.prepare(`
    SELECT id, username, display_name, avatar_url, profile_url
    FROM protected_users
    WHERE lower(username) = ?
  `).bind(targetLogin.toLowerCase()).first();
  const { user: viewer, expired } = await getSessionUser(request, env);
  const sameAccount = viewer?.username.toLowerCase() === targetLogin.toLowerCase();
  let relation = sameAccount ? 'self' : 'none';
  let followers = [];
  let following = [];
  let incomingRequests = [];

  if (target?.id) {
    const [followerRows, followingRows] = await Promise.all([
      env.AUTH_DB.prepare(`
        SELECT u.username, u.display_name, u.avatar_url, u.profile_url
        FROM follows f
        JOIN protected_users u ON u.id = f.follower_user_id
        WHERE f.followed_user_id = ?
        ORDER BY f.created_at DESC
        LIMIT 50
      `).bind(target.id).all(),
      env.AUTH_DB.prepare(`
        SELECT u.username, u.display_name, u.avatar_url, u.profile_url
        FROM follows f
        JOIN protected_users u ON u.id = f.followed_user_id
        WHERE f.follower_user_id = ?
        ORDER BY f.created_at DESC
        LIMIT 50
      `).bind(target.id).all(),
    ]);
    followers = (followerRows.results ?? []).map(publicProfile);
    following = (followingRows.results ?? []).map(publicProfile);
  }

  if (viewer && !sameAccount) {
    if (target?.id) {
      const existingFollow = await env.AUTH_DB.prepare(`
        SELECT 1 AS found
        FROM follows
        WHERE follower_user_id = ? AND followed_user_id = ?
      `).bind(viewer.id, target.id).first();
      if (existingFollow) relation = 'following';
    }
    if (relation === 'none') {
      const request = await env.AUTH_DB.prepare(`
        SELECT id FROM follow_requests
        WHERE requester_user_id = ? AND recipient_login = ? AND status = 'pending'
      `).bind(viewer.id, targetLogin.toLowerCase()).first();
      if (request) relation = 'pending';
    }
  }

  if (sameAccount) {
    const requestRows = await env.AUTH_DB.prepare(`
      SELECT
        r.id,
        r.created_at,
        u.username,
        u.display_name,
        u.avatar_url,
        u.profile_url
      FROM follow_requests r
      JOIN protected_users u ON u.id = r.requester_user_id
      WHERE r.recipient_login = ? AND r.status = 'pending'
      ORDER BY r.created_at DESC
      LIMIT 50
    `).bind(targetLogin.toLowerCase()).all();
    incomingRequests = (requestRows.results ?? []).map((request) => ({
      id: request.id,
      createdAt: request.created_at,
      requester: publicProfile(request),
    }));
  }

  return jsonResponse(200, {
    target: {
      login: targetLogin,
      displayName: target?.display_name ?? targetLogin,
      avatarUrl: target?.avatar_url ?? null,
    },
    viewer: viewer ? { username: viewer.username } : null,
    relation,
    followers,
    following,
    incomingRequests,
  }, expired ? { 'Set-Cookie': clearSessionCookie() } : {});
}

async function createSocialFollowRequest(request, env) {
  const origin = request.headers.get('Origin');
  const targetLogin = SITE_OWNER_BY_ORIGIN.get(origin)?.toLowerCase();
  if (!targetLogin) return jsonResponse(403, { error: 'This site is not registered for social follows.' });

  const { user, expired } = await getSessionUser(request, env);
  if (!user) return unauthorizedSession(expired);
  if (user.username.toLowerCase() === targetLogin) {
    return jsonResponse(409, { error: 'You cannot follow your own site.' });
  }

  const target = await env.AUTH_DB.prepare(
    'SELECT id FROM protected_users WHERE lower(username) = ?',
  ).bind(targetLogin).first();
  if (target?.id) {
    const existingFollow = await env.AUTH_DB.prepare(`
      SELECT 1 AS found
      FROM follows
      WHERE follower_user_id = ? AND followed_user_id = ?
    `).bind(user.id, target.id).first();
    if (existingFollow) return jsonResponse(200, { relation: 'following' });
  }

  const existingRequest = await env.AUTH_DB.prepare(`
    SELECT id FROM follow_requests
    WHERE requester_user_id = ? AND recipient_login = ? AND status = 'pending'
  `).bind(user.id, targetLogin).first();
  if (existingRequest) return jsonResponse(200, { relation: 'pending', requestId: existingRequest.id });

  const now = new Date().toISOString();
  const requestId = crypto.randomUUID();
  await env.AUTH_DB.prepare(`
    INSERT OR IGNORE INTO follow_requests (
      id, requester_user_id, recipient_login, status, created_at, updated_at
    ) VALUES (?, ?, ?, 'pending', ?, ?)
  `).bind(requestId, user.id, targetLogin, now, now).run();

  const savedRequest = await env.AUTH_DB.prepare(`
    SELECT id FROM follow_requests
    WHERE requester_user_id = ? AND recipient_login = ? AND status = 'pending'
  `).bind(user.id, targetLogin).first();
  if (!savedRequest?.id) throw new Error('The follow request could not be saved.');
  return jsonResponse(201, { relation: 'pending', requestId: savedRequest.id });
}

async function removeSocialFollow(request, env) {
  const targetLogin = SITE_OWNER_BY_ORIGIN.get(request.headers.get('Origin'))?.toLowerCase();
  if (!targetLogin) return jsonResponse(403, { error: 'This site is not registered for social follows.' });

  const { user, expired } = await getSessionUser(request, env);
  if (!user) return unauthorizedSession(expired);
  const target = await env.AUTH_DB.prepare(
    'SELECT id FROM protected_users WHERE lower(username) = ?',
  ).bind(targetLogin).first();

  if (target?.id) {
    await env.AUTH_DB.prepare(`
      DELETE FROM follows
      WHERE follower_user_id = ? AND followed_user_id = ?
    `).bind(user.id, target.id).run();
  }
  await env.AUTH_DB.prepare(`
    UPDATE follow_requests
    SET status = 'cancelled', updated_at = ?
    WHERE requester_user_id = ? AND recipient_login = ? AND status = 'pending'
  `).bind(new Date().toISOString(), user.id, targetLogin).run();
  return jsonResponse(200, { relation: 'none' });
}

async function respondToSocialRequest(request, env, requestId) {
  const targetLogin = SITE_OWNER_BY_ORIGIN.get(request.headers.get('Origin'))?.toLowerCase();
  if (!targetLogin) return jsonResponse(403, { error: 'This site is not registered for social follows.' });

  const { user, expired } = await getSessionUser(request, env);
  if (!user) return unauthorizedSession(expired);
  if (user.username.toLowerCase() !== targetLogin) {
    return jsonResponse(403, { error: 'Only this site owner can respond to its follow requests.' });
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(400, { error: 'The request body must be valid JSON.' });
  }
  const action = payload && typeof payload === 'object' ? payload.action : null;
  if (action !== 'accept' && action !== 'decline') {
    return jsonResponse(400, { error: 'Choose either accept or decline.' });
  }

  const existing = await env.AUTH_DB.prepare(`
    SELECT status FROM follow_requests
    WHERE id = ? AND recipient_login = ?
  `).bind(requestId, targetLogin).first();
  if (!existing) return jsonResponse(404, { error: 'Follow request not found.' });
  if (existing.status !== 'pending') {
    return jsonResponse(409, { error: 'This follow request has already been answered.' });
  }

  const now = new Date().toISOString();
  if (action === 'accept') {
    await env.AUTH_DB.batch([
      env.AUTH_DB.prepare(`
        UPDATE follow_requests
        SET status = 'accepted', updated_at = ?
        WHERE id = ? AND recipient_login = ? AND status = 'pending'
      `).bind(now, requestId, targetLogin),
      env.AUTH_DB.prepare(`
        INSERT OR IGNORE INTO follows (follower_user_id, followed_user_id, created_at)
        SELECT requester_user_id, ?, ?
        FROM follow_requests
        WHERE id = ? AND recipient_login = ? AND status = 'accepted'
      `).bind(user.id, now, requestId, targetLogin),
    ]);
  } else {
    await env.AUTH_DB.prepare(`
      UPDATE follow_requests
      SET status = 'declined', updated_at = ?
      WHERE id = ? AND recipient_login = ? AND status = 'pending'
    `).bind(now, requestId, targetLogin).run();
  }

  return jsonResponse(200, { status: action === 'accept' ? 'accepted' : 'declined' });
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
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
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
    } else if (request.method === 'GET' && path === '/api/social/overview') {
      response = await getSocialOverview(request, env);
    } else if (request.method === 'POST' && path === '/api/social/requests') {
      response = await createSocialFollowRequest(request, env);
    } else if (request.method === 'DELETE' && path === '/api/social/follow') {
      response = await removeSocialFollow(request, env);
    } else if (request.method === 'POST' && path.startsWith('/api/social/requests/')) {
      const requestMatch = path.match(/^\/api\/social\/requests\/([0-9a-f-]{36})\/respond$/i);
      response = requestMatch
        ? await respondToSocialRequest(request, env, requestMatch[1])
        : jsonResponse(404, { error: 'Not found.' });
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
