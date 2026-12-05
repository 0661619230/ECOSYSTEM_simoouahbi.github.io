const ROOM_ID_PATTERN = /^[a-f0-9]{48}$/i;
const DEVICE_ID_PATTERN = /^[a-f0-9]{24}$/i;
const CLIENT_ID_PATTERN = /^[a-f0-9]{32}$/i;
const TRACK_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_JSON_BYTES = 64 * 1024;
const LEASE_MS = 10_000;
const DEFAULT_STATE = { volumePercent: 100, muted: false, playing: false };
const encoder = new TextEncoder();
const FILE_SHARING_DISABLED = 'Imported audio sharing is disabled; only audio URLs sync.';

function jsonResponse(status, value) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function isHex(value, pattern) {
  return typeof value === 'string' && pattern.test(value);
}

function readPairing(values, { requireClient = false } = {}) {
  const { roomId, deviceId, clientId } = values;
  if (!isHex(roomId, ROOM_ID_PATTERN) ||
      !isHex(deviceId, DEVICE_ID_PATTERN) ||
      (requireClient && !isHex(clientId, CLIENT_ID_PATTERN)) ||
      (clientId && !isHex(clientId, CLIENT_ID_PATTERN))) {
    return null;
  }
  return {
    roomId: roomId.toLowerCase(),
    deviceId: deviceId.toLowerCase(),
    clientId: clientId?.toLowerCase() ?? '',
  };
}

function readPairingFromUrl(url, options) {
  return readPairing({
    roomId: url.searchParams.get('roomId'),
    deviceId: url.searchParams.get('deviceId'),
    clientId: url.searchParams.get('clientId'),
  }, options);
}

function allowedOrigins(env) {
  return new Set((env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().toLowerCase())
    .filter(Boolean));
}

function withCors(response, origin) {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Accept, Content-Type, Range');
  headers.set('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Length, Content-Range, ETag');
  headers.append('Vary', 'Origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function validateTrack(value) {
  if (!value || typeof value !== 'object' ||
      typeof value.id !== 'string' || !TRACK_ID_PATTERN.test(value.id) ||
      typeof value.title !== 'string' || value.title.length > 300 ||
      typeof value.artist !== 'string' || value.artist.length > 300 ||
      !['file', 'url'].includes(value.kind)) return false;
  if (value.kind === 'file') {
    return value.fileFingerprint === undefined ||
      (typeof value.fileFingerprint === 'string' && value.fileFingerprint.length <= 512);
  }
  if (typeof value.audioUrl !== 'string' || value.audioUrl.length > 2048) return false;
  try {
    return ['http:', 'https:'].includes(new URL(value.audioUrl).protocol);
  } catch {
    return false;
  }
}

function getRoomIdFromRequest(request) {
  const url = new URL(request.url);
  if (request.method === 'POST' && ['/v1/lease', '/v1/command'].includes(url.pathname)) {
    return request.clone().json().then((body) => body?.roomId);
  }
  return Promise.resolve(url.searchParams.get('roomId'));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') {
      return jsonResponse(200, { status: 'ok' });
    }

    if (!url.pathname.startsWith('/v1/')) {
      return env.ASSETS.fetch(request);
    }

    const origin = request.headers.get('Origin');
    const origins = allowedOrigins(env);
    if (!origin || !origins.has(origin.toLowerCase())) {
      return jsonResponse(403, { error: 'A configured client origin is required.' });
    }
    if (request.method === 'OPTIONS') {
      return withCors(new Response(null, { status: 204 }), origin);
    }

    let roomId;
    try {
      roomId = await getRoomIdFromRequest(request);
    } catch {
      return withCors(jsonResponse(400, { error: 'Request body must be valid JSON.' }), origin);
    }
    if (!isHex(roomId, ROOM_ID_PATTERN)) {
      return withCors(jsonResponse(400, { error: 'A valid room code is required.' }), origin);
    }

    try {
      const id = env.MUSIC_ROOMS.idFromName(roomId.toLowerCase());
      const room = env.MUSIC_ROOMS.get(id);
      return withCors(await room.fetch(request), origin);
    } catch (error) {
      console.error('Music relay request failed.', error);
      return withCors(jsonResponse(503, { error: 'The music sync service is temporarily unavailable.' }), origin);
    }
  },
};

export class MusicRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.listeners = new Map();
  }

  async fetch(request) {
    try {
      return await this.route(request);
    } catch (error) {
      if (error instanceof RangeError) {
        return jsonResponse(413, { error: error.message });
      }
      if (error instanceof SyntaxError) {
        return jsonResponse(400, { error: 'Request body must be valid JSON.' });
      }
      console.error('Music room request failed.', error);
      return jsonResponse(500, { error: 'The music room could not complete the request.' });
    }
  }

  async route(request) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === '/v1/events' && request.method === 'GET') {
      const pairing = readPairingFromUrl(url, { requireClient: true });
      if (!pairing) return jsonResponse(400, { error: 'A valid client ID and pairing code are required.' });
      return this.openEvents(request, pairing);
    }

    if (['/v1/lease', '/v1/command'].includes(pathname) && request.method === 'POST') {
      const body = await this.readJson(request);
      const pairing = readPairing(body, { requireClient: true });
      if (!pairing) return jsonResponse(400, { error: 'A valid client ID and pairing code are required.' });
      return pathname === '/v1/lease'
        ? this.handleLease(body, pairing)
        : this.handleCommand(body, pairing);
    }

    const pairing = readPairingFromUrl(url);
    if (!pairing) return jsonResponse(400, { error: 'A valid pairing code is required.' });

    if (pathname === '/v1/state' && request.method === 'GET') {
      return jsonResponse(200, await this.getState());
    }
    if (pathname === '/v1/library' && request.method === 'GET') {
      return this.readLibrary(pairing);
    }
    if (pathname === '/v1/library' && request.method === 'PUT') {
      return this.syncLibrary(request, pairing);
    }

    const audioMatch = pathname.match(/^\/v1\/library\/audio\/([a-zA-Z0-9_-]{1,128})$/);
    if (audioMatch && request.method === 'GET') {
      return jsonResponse(410, { error: FILE_SHARING_DISABLED });
    }
    const fileMatch = pathname.match(/^\/v1\/library\/([a-zA-Z0-9_-]{1,128})\/file$/);
    if (fileMatch && request.method === 'PUT') {
      return jsonResponse(410, { error: FILE_SHARING_DISABLED });
    }
    const trackMatch = pathname.match(/^\/v1\/library\/([a-zA-Z0-9_-]{1,128})$/);
    if (trackMatch && request.method === 'DELETE') {
      return this.deleteTrack(pairing, trackMatch[1]);
    }
    return jsonResponse(404, { error: 'Not found.' });
  }

  async readJson(request) {
    const contentLength = Number(request.headers.get('Content-Length') ?? 0);
    if (contentLength > MAX_JSON_BYTES) throw new RangeError('Request body is too large.');
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) {
      throw new RangeError('Request body is too large.');
    }
    return JSON.parse(text);
  }

  async getState() {
    return (await this.ctx.storage.get('state')) ?? DEFAULT_STATE;
  }

  async getTracks() {
    return (await this.ctx.storage.get('tracks')) ?? [];
  }

  broadcast(eventName, value, deviceId) {
    const message = encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(value)}\n\n`);
    for (const [key, listener] of this.listeners) {
      if (deviceId && listener.deviceId !== deviceId) continue;
      try {
        listener.controller.enqueue(message);
      } catch {
        clearInterval(listener.keepAlive);
        this.listeners.delete(key);
      }
    }
  }

  async openEvents(request, pairing) {
    await this.releaseExpiredLease();
    const state = await this.getState();
    const lease = await this.ctx.storage.get('lease');
    let listener;
    const stream = new ReadableStream({
      start: (controller) => {
        const key = `${pairing.deviceId}:${pairing.clientId}`;
        const prior = this.listeners.get(key);
        if (prior) {
          clearInterval(prior.keepAlive);
          try { prior.controller.close(); } catch { /* The previous stream may already be closed. */ }
        }
        controller.enqueue(encoder.encode('retry: 3000\n\n'));
        controller.enqueue(encoder.encode(`event: owner\ndata: ${JSON.stringify({
          clientId: lease && lease.expiresAt > Date.now() ? lease.clientId : null,
        })}\n\n`));
        controller.enqueue(encoder.encode(`event: state\ndata: ${JSON.stringify(state)}\n\n`));
        listener = {
          controller,
          deviceId: pairing.deviceId,
          keepAlive: setInterval(() => {
            try {
              controller.enqueue(encoder.encode(': keep-alive\n\n'));
            } catch {
              clearInterval(listener.keepAlive);
              this.listeners.delete(key);
            }
          }, 15_000),
        };
        this.listeners.set(key, listener);
      },
      cancel: () => {
        const key = `${pairing.deviceId}:${pairing.clientId}`;
        if (this.listeners.get(key) === listener) {
          clearInterval(listener.keepAlive);
          this.listeners.delete(key);
        }
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        'Cache-Control': 'no-cache, no-transform',
        'Content-Type': 'text/event-stream; charset=utf-8',
      },
    });
  }

  async releaseExpiredLease() {
    const lease = await this.ctx.storage.get('lease');
    if (!lease || lease.expiresAt > Date.now()) return lease ?? null;
    await this.ctx.storage.delete('lease');
    const state = { ...(await this.getState()), playing: false };
    await this.ctx.storage.put('state', state);
    this.broadcast('owner', { clientId: null });
    this.broadcast('state', state);
    return null;
  }

  async handleLease(body, pairing) {
    if (!['acquire', 'heartbeat', 'release'].includes(body.action)) {
      return jsonResponse(400, { error: 'Invalid music lease request.' });
    }
    let lease = await this.releaseExpiredLease();
    const now = Date.now();
    let granted = false;
    if (body.action === 'release') {
      if (lease?.clientId === pairing.clientId) {
        await this.ctx.storage.delete('lease');
        const state = { ...(await this.getState()), playing: false };
        await this.ctx.storage.put('state', state);
        this.broadcast('owner', { clientId: null }, pairing.deviceId);
        this.broadcast('state', state);
        lease = null;
        granted = true;
      }
    } else if (body.action === 'heartbeat') {
      if (lease?.clientId === pairing.clientId) {
        lease = { clientId: pairing.clientId, deviceId: pairing.deviceId, expiresAt: now + LEASE_MS };
        await this.ctx.storage.put('lease', lease);
        granted = true;
      }
    } else if (!lease || lease.clientId === pairing.clientId) {
      lease = { clientId: pairing.clientId, deviceId: pairing.deviceId, expiresAt: now + LEASE_MS };
      await this.ctx.storage.put('lease', lease);
      granted = true;
      this.broadcast('owner', { clientId: pairing.clientId }, pairing.deviceId);
    }
    return jsonResponse(200, { granted, ownerClientId: lease?.clientId ?? null });
  }

  async handleCommand(body, pairing) {
    const command = body.command;
    if (!command || !['play', 'pause', 'mute', 'unmute', 'volume'].includes(command.type) ||
        (command.type === 'volume' && (!Number.isInteger(command.value) || command.value < 0 || command.value > 200))) {
      return jsonResponse(400, { error: 'The music command is invalid.' });
    }
    const state = await this.getState();
    if (command.type === 'play' || command.type === 'pause') state.playing = command.type === 'play';
    if (command.type === 'mute' || command.type === 'unmute') state.muted = command.type === 'mute';
    if (command.type === 'volume') state.volumePercent = command.value;
    await this.ctx.storage.put('state', state);
    this.broadcast('command', { type: command.type, value: command.value, senderId: pairing.clientId });
    this.broadcast('state', state);
    return jsonResponse(200, { sent: true });
  }

  async readLibrary(pairing) {
    const tracks = (await this.getTracks())
      .filter((track) => track.kind === 'url')
      .sort((left, right) => left.title.localeCompare(right.title))
      .map((track) => ({
        id: track.id,
        title: track.title,
        artist: track.artist,
        kind: track.kind,
        audioUrl: track.kind === 'file'
          ? `/v1/library/audio/${encodeURIComponent(track.id)}?roomId=${pairing.roomId}&deviceId=${pairing.deviceId}`
          : track.audioUrl,
      }));
    return jsonResponse(200, { tracks });
  }

  async syncLibrary(request, pairing) {
    const body = await this.readJson(request);
    if (!body || !Array.isArray(body.tracks) || body.tracks.length > 500 ||
        !body.tracks.every(validateTrack)) {
      return jsonResponse(400, { error: 'The shared library must contain up to 500 valid tracks.' });
    }
    const tracks = await this.getTracks();
    for (const incoming of body.tracks) {
      if (incoming.kind !== 'url') continue;
      const index = tracks.findIndex((track) => track.id === incoming.id);
      const next = {
        id: incoming.id,
        title: incoming.title,
        artist: incoming.artist,
        kind: 'url',
        audioUrl: incoming.audioUrl,
      };
      if (index === -1) tracks.push(next);
      else tracks[index] = next;
    }
    await this.ctx.storage.put('tracks', tracks);
    this.broadcast('library', {});
    return jsonResponse(200, { missingFiles: [] });
  }

  async deleteTrack(pairing, trackId) {
    const tracks = await this.getTracks();
    const index = tracks.findIndex((track) => track.id === trackId);
    if (index === -1) return jsonResponse(404, { error: 'The shared track was not found.' });
    tracks.splice(index, 1);
    await this.ctx.storage.put('tracks', tracks);
    this.broadcast('library', {});
    return new Response(null, { status: 204 });
  }
}
