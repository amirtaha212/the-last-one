// LAST LIGHT MULTIPLAYER — tiny server for GitHub / Render.
// No extra packages needed, just Node 18 or newer.
//
// What it does:
//  - Serves the game files in this folder (index.html + assets/).
//  - Answers POST /actions — the same actions the game in Muse uses:
//    createRoom, joinRoom, getRoom, sync, sendChat, getChat,
//    sendSignal, getSignals, createAccount, login, saveGame, leaveRoom.
//    The game sends { action, args } and expects back { data: ... }
//    on success, or { error: "plain message" } when something is wrong.
//  - Saves accounts and rooms to data.json in this folder, so a restart
//    keeps them if the file is still there. On Render's free plan the
//    files can disappear when Render restarts or sleeps — see README.md.
//
// Voice chat is peer-to-peer (WebRTC) between the players' browsers.
// This server only passes the little "hello, call me" messages
// (offers / answers / ICE candidates) between them, through sendSignal
// and getSignals. The voices themselves never go through this server.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.join(ROOT, 'data.json');

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L look-alikes
const PLAYER_COLORS = ['#ffb347', '#57e6ff', '#7dff6a', '#ff6ad5', '#c792ff', '#ffe45e'];

function makeCode() {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}
function hashPassword(salt, password) {
  return crypto.createHash('sha256').update(`${salt}:${password}`).digest('hex');
}
function isInt(n) { return typeof n === 'number' && Number.isInteger(n); }
function isNum(n) { return typeof n === 'number' && Number.isFinite(n); }
function bad(msg) { throw new Error(msg); }
function needStr(v, max, label) {
  if (typeof v !== 'string' || v.length === 0 || v.length > max) bad(`${label} looks wrong.`);
  return v;
}
function checkUsername(v) {
  if (typeof v !== 'string') bad('Usernames need at least 3 characters.');
  const name = v.trim();
  if (name.length < 3) bad('Usernames need at least 3 characters.');
  if (name.length > 16) bad('Usernames can be at most 16 characters.');
  if (!/^[A-Za-z0-9_ ]+$/.test(name)) bad('Use letters, numbers, spaces or _ only.');
  return name;
}
function checkPassword(v) {
  if (typeof v !== 'string' || v.length < 4) bad('Passwords need at least 4 characters.');
  if (v.length > 64) bad('That password is too long.');
  return v;
}
function checkSave(s) {
  if (!s || typeof s !== 'object') bad('That saved game looks wrong.');
  const chk = (v, lo, hi, label) => { if (!isNum(v) || v < lo || v > hi) bad(`${label} in the saved game looks wrong.`); return v; };
  const chkInt = (v, lo, hi, label) => { if (!isInt(v) || v < lo || v > hi) bad(`${label} in the saved game looks wrong.`); return v; };
  if (!Array.isArray(s.loadout) || s.loadout.length > 7) bad('That saved game looks wrong.');
  for (const w of s.loadout) if (w !== null && (typeof w !== 'string' || w.length > 24)) bad('That saved game looks wrong.');
  if (!Array.isArray(s.ownedGuns) || s.ownedGuns.length > 16) bad('That saved game looks wrong.');
  for (const w of s.ownedGuns) if (typeof w !== 'string' || w.length > 24) bad('That saved game looks wrong.');
  return {
    missionNo: chkInt(s.missionNo, 1, 9999, 'Mission'),
    materials: chkInt(s.materials, 0, 1000000, 'Materials'),
    health: chk(s.health, 0, 100, 'Health'),
    armor: chk(s.armor, 0, 100, 'Armor'),
    intel: chkInt(s.intel, 0, 1000, 'Robot intel'),
    slot: chkInt(s.slot, 0, 6, 'Weapon slot'),
    loadout: s.loadout,
    ownedGuns: s.ownedGuns,
    x: chk(s.x, -2000, 2000, 'Position'),
    z: chk(s.z, -2000, 2000, 'Position'),
    yaw: chk(s.yaw, -100, 100, 'Direction'),
  };
}

// ---------------------------------------------------------------------------
// Saved data (accounts, rooms, chat, voice signals). Kept in memory and
// written to data.json after every change. data.json is in .gitignore —
// never upload it to GitHub, it holds password hashes.
// ---------------------------------------------------------------------------
let state = {
  accounts: {},   // lowerUsername -> { username, displayName, salt, passHash, saveJson, createdAt, updatedAt }
  rooms: {},      // CODE -> { code, mode, expected, status, hostPlayerId, stateJson, wave, createdAt }
  players: {},    // playerId -> { id, roomCode, name, color, joinedAt, lastSeen, x,y,z,yaw,pitch,hp,weapon,voiceOn }
  chat: [],       // { id, roomCode, playerId, name, color, text, createdAt }
  hitEvents: [],  // { id, roomCode, robot, dmg, shield, melee, fromPlayer, consumed }
  damageEvents: [], // { id, roomCode, target, dmg, consumed }
  jobEvents: [],  // { id, roomCode, fromPlayer, kind, n, label, consumed }
  voiceSignals: [], // { id, roomCode, fromId, toId, kind, payload, consumed }
  nextChatId: 1, nextEventId: 1, nextSignalId: 1,
};
let saveTimer = null;
function loadState() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (raw && typeof raw === 'object') state = { ...state, ...raw };
  } catch { /* start fresh if the file is broken */ }
}
function persist() {
  // Write at most once a second, so the 4-times-a-second sync loop
  // does not hammer the disk.
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { fs.writeFileSync(DATA_FILE, JSON.stringify(state)); } catch { /* keep playing even if saving fails */ }
  }, 1000);
}
loadState();

function pruneOldRooms() {
  const now = Date.now();
  for (const [code, room] of Object.entries(state.rooms)) {
    if (now - room.createdAt > 6 * 60 * 60 * 1000) {
      delete state.rooms[code];
      for (const [id, p] of Object.entries(state.players)) if (p.roomCode === code) delete state.players[id];
      state.chat = state.chat.filter((m) => m.roomCode !== code);
      state.hitEvents = state.hitEvents.filter((e) => e.roomCode !== code);
      state.damageEvents = state.damageEvents.filter((e) => e.roomCode !== code);
      state.jobEvents = state.jobEvents.filter((e) => e.roomCode !== code);
      state.voiceSignals = state.voiceSignals.filter((e) => e.roomCode !== code);
    }
  }
}
function getRoomOrBad(code) {
  const c = String(code || '').trim().toUpperCase();
  const room = state.rooms[c];
  if (!room) bad('No room with that code — check the code and try again.');
  return room;
}
function findAccount(username, password) {
  const key = String(username || '').trim().toLowerCase();
  const row = state.accounts[key];
  if (!row) return null;
  return hashPassword(row.salt, password) === row.passHash ? row : null;
}

// ---------------------------------------------------------------------------
// The 11 game actions — same names, same inputs, same answers as in Muse.
// ---------------------------------------------------------------------------
const Actions = {
  createRoom(args) {
    pruneOldRooms();
    const expected = args.expectedPlayers;
    if (!isInt(expected) || expected < 2 || expected > 6) bad('Pick 2 to 6 players.');
    const name = needStr(args.name && String(args.name).trim(), 16, 'Name');
    const mode = args.mode === 'world' ? 'world' : 'battle';
    let code = makeCode();
    for (let tries = 0; tries < 12; tries++) {
      if (!state.rooms[code]) break;
      code = makeCode();
    }
    const playerId = crypto.randomUUID();
    const now = Date.now();
    state.rooms[code] = { code, mode, expected, status: 'lobby', hostPlayerId: playerId, stateJson: null, wave: 0, createdAt: now };
    state.players[playerId] = { id: playerId, roomCode: code, name, color: PLAYER_COLORS[0], joinedAt: now, lastSeen: now, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: 100, weapon: null, voiceOn: 0 };
    persist();
    return { code, playerId, color: PLAYER_COLORS[0], expected, joined: 1, mode };
  },

  joinRoom(args) {
    pruneOldRooms();
    const room = getRoomOrBad(args.code);
    if (room.status !== 'lobby') bad('That game already started.');
    const name = needStr(args.name && String(args.name).trim(), 16, 'Name');
    const seated = Object.values(state.players).filter((p) => p.roomCode === room.code);
    if (seated.length >= room.expected) bad('That room is already full.');
    const playerId = crypto.randomUUID();
    const color = PLAYER_COLORS[seated.length % PLAYER_COLORS.length];
    const now = Date.now();
    state.players[playerId] = { id: playerId, roomCode: room.code, name, color, joinedAt: now, lastSeen: now, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: 100, weapon: null, voiceOn: 0 };
    const joined = seated.length + 1;
    const status = joined >= room.expected ? 'playing' : 'lobby';
    if (status === 'playing') room.status = 'playing';
    persist();
    return { playerId, color, expected: room.expected, joined, status, mode: room.mode };
  },

  getRoom(args) {
    const room = getRoomOrBad(args.code);
    const players = Object.values(state.players)
      .filter((p) => p.roomCode === room.code)
      .map((p) => ({ id: p.id, name: p.name, color: p.color }));
    return { status: room.status, expected: room.expected, mode: room.mode, players };
  },

  sync(args) {
    const room = getRoomOrBad(args.code);
    const me = state.players[args.playerId];
    if (!me || me.roomCode !== room.code) bad('That room is gone.');
    const now = Date.now();
    const isHost = room.hostPlayerId === args.playerId;
    const num = (v, fallback = 0) => (isNum(v) ? v : fallback);
    // Publish my own state.
    Object.assign(me, {
      x: num(args.x), y: num(args.y), z: num(args.z), yaw: num(args.yaw), pitch: num(args.pitch),
      hp: num(args.hp, 100), weapon: typeof args.weapon === 'string' ? args.weapon.slice(0, 24) : null,
      voiceOn: args.voiceOn === 1 ? 1 : 0, lastSeen: now,
    });
    // Queue my outgoing events.
    for (const h of Array.isArray(args.hits) ? args.hits.slice(0, 60) : []) {
      state.hitEvents.push({ id: state.nextEventId++, roomCode: room.code, robot: h.robot | 0, dmg: h.dmg | 0, shield: h.shield ? 1 : 0, melee: h.melee ? 1 : 0, fromPlayer: args.playerId, consumed: 0 });
    }
    for (const d of Array.isArray(args.dmgOut) ? args.dmgOut.slice(0, 60) : []) {
      state.damageEvents.push({ id: state.nextEventId++, roomCode: room.code, target: String(d.to), dmg: d.dmg | 0, consumed: 0 });
    }
    for (const e of Array.isArray(args.events) ? args.events.slice(0, 20) : []) {
      state.jobEvents.push({ id: state.nextEventId++, roomCode: room.code, fromPlayer: args.playerId, kind: String(e.kind).slice(0, 24), n: e.n | 0, label: typeof e.label === 'string' ? e.label.slice(0, 64) : null, consumed: 0 });
    }
    let hits = [], dmgIn = [], events = [];
    let snapshot = room.stateJson;
    if (isHost) {
      if (typeof args.snapshot === 'string' && args.snapshot) {
        room.stateJson = args.snapshot; room.wave = isInt(args.wave) ? args.wave : room.wave; snapshot = args.snapshot;
      }
      const pending = state.hitEvents.filter((h) => h.roomCode === room.code && !h.consumed);
      hits = pending.filter((h) => h.fromPlayer !== args.playerId).map((h) => ({ robot: h.robot, dmg: h.dmg, shield: h.shield, melee: h.melee }));
      for (const h of pending) h.consumed = 1;
      const pendingJobs = state.jobEvents.filter((e) => e.roomCode === room.code && !e.consumed);
      events = pendingJobs.filter((e) => e.fromPlayer !== args.playerId).map((e) => ({ kind: e.kind, n: e.n, label: e.label }));
      for (const e of pendingJobs) e.consumed = 1;
    } else {
      const pending = state.damageEvents.filter((d) => d.roomCode === room.code && d.target === args.playerId && !d.consumed);
      dmgIn = pending.map((d) => d.dmg);
      for (const d of pending) d.consumed = 1;
    }
    const players = Object.values(state.players)
      .filter((p) => p.roomCode === room.code && p.id !== args.playerId)
      .map((p) => ({ id: p.id, name: p.name, color: p.color, x: p.x || 0, y: p.y || 0, z: p.z || 0, yaw: p.yaw || 0, pitch: p.pitch || 0, hp: p.hp ?? 100, weapon: p.weapon ?? null, voiceOn: p.voiceOn || 0 }));
    persist();
    return { status: room.status, players, snapshot, hits, dmgIn, events };
  },

  sendChat(args) {
    const code = String(args.code || '').trim().toUpperCase();
    const me = state.players[args.playerId];
    if (!me || me.roomCode !== code) bad('You are not in that room.');
    const text = needStr(args.text && String(args.text).trim(), 200, 'Message');
    const id = state.nextChatId++;
    state.chat.push({ id, roomCode: code, playerId: args.playerId, name: me.name, color: me.color, text, createdAt: Date.now() });
    persist();
    return { id };
  },

  getChat(args) {
    const code = String(args.code || '').trim().toUpperCase();
    const sinceId = isInt(args.sinceId) ? args.sinceId : 0;
    const messages = state.chat
      .filter((m) => m.roomCode === code && m.id > sinceId)
      .sort((a, b) => a.id - b.id)
      .slice(-80)
      .map((m) => ({ id: m.id, playerId: m.playerId, name: m.name, color: m.color, text: m.text, at: m.createdAt }));
    return { messages };
  },

  sendSignal(args) {
    const code = String(args.code || '').trim().toUpperCase();
    const kind = args.kind;
    if (kind !== 'offer' && kind !== 'answer' && kind !== 'ice') bad('That voice message looks wrong.');
    const payload = needStr(args.payload, 24000, 'Voice message');
    needStr(args.fromId, 64, 'Player');
    needStr(args.toId, 64, 'Player');
    state.voiceSignals.push({ id: state.nextSignalId++, roomCode: code, fromId: args.fromId, toId: args.toId, kind, payload, consumed: 0 });
    persist();
    return { ok: true };
  },

  getSignals(args) {
    const code = String(args.code || '').trim().toUpperCase();
    const rows = state.voiceSignals
      .filter((s) => s.roomCode === code && s.toId === args.playerId && !s.consumed)
      .sort((a, b) => a.id - b.id);
    const signals = rows.map((s) => ({ id: s.id, fromId: s.fromId, kind: s.kind, payload: s.payload }));
    for (const s of rows) s.consumed = 1;
    persist();
    return { signals };
  },

  createAccount(args) {
    const displayName = checkUsername(args.username);
    const password = checkPassword(args.password);
    const key = displayName.toLowerCase();
    if (state.accounts[key]) bad("That username is taken — pick another one, or log in if it's yours.");
    const salt = crypto.randomUUID();
    const now = Date.now();
    state.accounts[key] = { username: key, displayName, salt, passHash: hashPassword(salt, password), saveJson: null, createdAt: now, updatedAt: now };
    persist();
    return { username: displayName };
  },

  login(args) {
    const row = findAccount(args.username, args.password);
    if (!row) bad('Wrong username or password — check both and try again.');
    let save = null;
    if (row.saveJson) {
      try { save = checkSave(JSON.parse(row.saveJson)); } catch { save = null; }
    }
    return { username: row.displayName, save };
  },

  saveGame(args) {
    const row = findAccount(args.username, args.password);
    if (!row) bad('Wrong username or password — your game was not saved.');
    const save = checkSave(args.save);
    row.saveJson = JSON.stringify(save);
    row.updatedAt = Date.now();
    persist();
    return { ok: true, savedAt: row.updatedAt };
  },

  leaveRoom(args) {
    delete state.players[args.playerId];
    persist();
    return { ok: true };
  },
};

// ---------------------------------------------------------------------------
// HTTP server: static files + POST /actions + GET /healthz
// ---------------------------------------------------------------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function resolveSafe(rel) {
  const file = path.normalize(path.join(ROOT, rel));
  return file.startsWith(ROOT + path.sep) || file === ROOT ? file : null;
}

const server = http.createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); res.end('Bad request'); return; }

  if (urlPath === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }

  if (req.method === 'POST' && urlPath === '/actions') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 256 * 1024) { req.destroy(); }
    });
    req.on('end', () => {
      let parsed;
      try { parsed = JSON.parse(body || '{}'); } catch { sendJson(res, 400, { error: 'Could not read that message.' }); return; }
      const fn = Actions[parsed.action];
      if (typeof fn !== 'function') { sendJson(res, 400, { error: `Unknown action: ${String(parsed.action)}` }); return; }
      try {
        const data = fn(parsed.args || {});
        sendJson(res, 200, { data });
      } catch (e) {
        sendJson(res, 400, { error: e && e.message ? String(e.message) : 'Something went wrong. Please try again.' });
      }
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end('Not allowed'); return; }
  if (urlPath === '/') urlPath = '/index.html';
  const file = resolveSafe(urlPath.slice(1));
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, () => console.log(`LAST LIGHT MULTIPLAYER running at http://localhost:${PORT}`));
