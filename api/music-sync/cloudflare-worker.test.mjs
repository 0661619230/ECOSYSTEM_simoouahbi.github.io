import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { MusicRoom } from './cloudflare-worker.mjs';

const origin = 'https://simoouahbi.github.io';
const roomId = 'a'.repeat(48);
const deviceId = 'b'.repeat(24);
const clientId = 'c'.repeat(32);

class MemoryStorage {
  values = new Map();

  async get(key) {
    const value = this.values.get(key);
    return value === undefined ? undefined : structuredClone(value);
  }

  async put(key, value) {
    this.values.set(key, structuredClone(value));
  }

  async delete(key) {
    return this.values.delete(key);
  }
}

function createEnvironment() {
  const rooms = new Map();
  const env = {
    ALLOWED_ORIGINS: origin,
    ASSETS: { fetch: async () => new Response('site asset') },
    MUSIC_ROOMS: {
      idFromName: (name) => name,
      get: (name) => {
        if (!rooms.has(name)) {
          const ctx = { storage: new MemoryStorage() };
          rooms.set(name, new MusicRoom(ctx, env));
        }
        return { fetch: (request) => rooms.get(name).fetch(request) };
      },
    },
  };
  return env;
}

function apiRequest(path, { method = 'GET', body, headers = {} } = {}) {
  return new Request(`https://relay.example${path}`, {
    method,
    headers: { Origin: origin, ...headers },
    body,
  });
}

function pairedQuery() {
  return `roomId=${roomId}&deviceId=${deviceId}&clientId=${clientId}`;
}

test('health endpoint returns 200 and static assets fall through', async () => {
  const env = createEnvironment();
  const health = await worker.fetch(new Request('https://relay.example/healthz'), env);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  const asset = await worker.fetch(new Request('https://relay.example/about.html'), env);
  assert.equal(await asset.text(), 'site asset');
});

test('relay rejects unconfigured origins and answers preflight for allowed origins', async () => {
  const env = createEnvironment();
  const rejected = await worker.fetch(new Request('https://relay.example/v1/library', {
    headers: { Origin: 'https://not-allowed.example' },
  }), env);
  assert.equal(rejected.status, 403);

  const preflight = await worker.fetch(apiRequest('/v1/library', { method: 'OPTIONS' }), env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
});

test('paired library syncs URL tracks without R2 and rejects imported audio sharing', async () => {
  const env = createEnvironment();
  const manifestResponse = await worker.fetch(apiRequest(`/v1/library?${pairedQuery()}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tracks: [
        { id: 'song-1', title: 'Song', artist: 'Artist', kind: 'file', fileFingerprint: '5:audio/mpeg:Song:1' },
        { id: 'url-1', title: 'Remote', artist: 'Artist', kind: 'url', audioUrl: 'https://cdn.example/song.mp3' },
      ],
    }),
  }), env);
  assert.equal(manifestResponse.status, 200);
  assert.deepEqual(await manifestResponse.json(), { missingFiles: [] });

  const libraryResponse = await worker.fetch(apiRequest(`/v1/library?${pairedQuery()}`), env);
  const library = await libraryResponse.json();
  assert.deepEqual(library.tracks, [
    { id: 'url-1', title: 'Remote', artist: 'Artist', kind: 'url', audioUrl: 'https://cdn.example/song.mp3' },
  ]);

  const uploadResponse = await worker.fetch(apiRequest(`/v1/library/song-1/file?${pairedQuery()}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'audio/mpeg' },
    body: new Blob(['music']),
  }), env);
  assert.equal(uploadResponse.status, 410);
  assert.deepEqual(await uploadResponse.json(), {
    error: 'Imported audio sharing is disabled; only audio URLs sync.',
  });

  const audioResponse = await worker.fetch(apiRequest(`/v1/library/audio/song-1?${pairedQuery()}`), env);
  assert.equal(audioResponse.status, 410);
});

test('playback lease and command state are persisted in the room', async () => {
  const env = createEnvironment();
  const identity = { roomId, deviceId, clientId };
  const lease = await worker.fetch(apiRequest('/v1/lease', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...identity, action: 'acquire' }),
  }), env);
  assert.deepEqual(await lease.json(), { granted: true, ownerClientId: clientId });

  const command = await worker.fetch(apiRequest('/v1/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...identity, command: { type: 'volume', value: 160 } }),
  }), env);
  assert.equal(command.status, 200);

  const state = await worker.fetch(apiRequest(`/v1/state?${pairedQuery()}`), env);
  assert.deepEqual(await state.json(), { volumePercent: 160, muted: false, playing: false });
});
