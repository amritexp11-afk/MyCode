const STATE_KEY = "api-state";
const PUBLISHED_CATALOG_KEY = "published-catalog";
const PRESENCE_TTL_MS = 45_000;
const PLAYER_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const PLAYER_KEY_PATTERN = /^[0-9a-f]{64}$/;
const GAME_PATTERN = /^[A-Za-z0-9_-]{1,48}$/;
const SERVER_PATTERN = /^[A-Za-z0-9_-]{1,48}$/;
const AVATAR_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const MAX_BODY_BYTES = 8192;
const MAX_CHAT_HISTORY = 500;
const MAX_PUBLISHED_GAME_BYTES = 512 * 1024;
const MAX_PUBLISHED_GAMES = 500;
const PUBLISHED_ID_PATTERN = /^[0-9a-f-]{36}$/i;
const AUTH_COOKIE_NAME = "__Host-mycode_session";
const AUTH_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_HASH_ITERATIONS = 100_000;
const AUTH_ALLOWED_ORIGINS = new Set([
  "https://mycode.mycode-web.workers.dev",
  "http://localhost:8765",
  "http://127.0.0.1:8765",
  "http://0.0.0.0:8765",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
]);

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Player-Key",
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function authJsonResponse(status, payload, request, cookie = null) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  });
  addAuthCorsHeaders(headers, request);
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(payload), { status, headers });
}

function authOptionsResponse(request) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Player-Key",
    "Cache-Control": "no-store",
  });
  addAuthCorsHeaders(headers, request);
  return new Response(null, { status: 204, headers });
}

function addAuthCorsHeaders(headers, request) {
  const origin = request.headers.get("Origin");
  if (origin && AUTH_ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Vary", "Origin");
  }
}

function authCookie(request, token, maxAge) {
  const origin = request.headers.get("Origin");
  const sameSite = !origin || origin === new URL(request.url).origin ? "Lax" : "None";
  return `${AUTH_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=${maxAge}`;
}

function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value) {
  return bytesToHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function derivePasswordHash(password, saltHex) {
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map((part) => Number.parseInt(part, 16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const hash = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PASSWORD_HASH_ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  return bytesToHex(hash);
}

function hashesMatch(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function publicUser(user) {
  return { id: user.id, username: user.username, createdAt: user.createdAt };
}

function emptyResponse() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Player-Key",
      "Cache-Control": "no-store",
    },
  });
}

function initialState() {
  return { players: [], messages: [], nextSequence: 1 };
}

function validGame(value) {
  return typeof value === "string" && GAME_PATTERN.test(value);
}

function printable(value) {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}

async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  const contentLength = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error("Request body size is invalid.");
  }
  if (!request.body) throw new Error("Request body size is invalid.");

  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("Request body size is invalid.");
    }
    chunks.push(value);
  }
  if (size < 1) throw new Error("Request body size is invalid.");

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Request body must be a JSON object.");
  }
  return payload;
}

function validateAvatar(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) || value.version !== 1) {
    throw new Error("Avatar must use version 1.");
  }
  if (!Array.isArray(value.parts) || value.parts.length < 1 || value.parts.length > 20) {
    throw new Error("Avatar must contain 1-20 parts.");
  }

  const parts = value.parts.map((part) => {
    if (!part || typeof part !== "object" || !["box", "cylinder"].includes(part.shape)) {
      throw new Error("Avatar parts must be boxes or cylinders.");
    }
    const vectors = {};
    for (const key of ["position", "rotation", "scale"]) {
      const vector = part[key];
      if (
        !Array.isArray(vector)
        || vector.length !== 3
        || vector.some((number) => typeof number !== "number" || !Number.isFinite(number) || Math.abs(number) > 10)
      ) {
        throw new Error(`Invalid avatar ${key}.`);
      }
      vectors[key] = vector.map(Number);
    }
    if (vectors.scale.some((number) => number < 0.05 || number > 5)) {
      throw new Error("Avatar part scale must be between 0.05 and 5.");
    }
    if (
      !Array.isArray(part.size)
      || part.size.length !== 3
      || part.size.some((number) => typeof number !== "number" || !Number.isFinite(number) || number <= 0 || number > 8)
    ) {
      throw new Error("Invalid avatar part size.");
    }
    if (typeof part.color !== "string" || !AVATAR_COLOR_PATTERN.test(part.color)) {
      throw new Error("Invalid avatar part color.");
    }

    const result = {
      shape: part.shape,
      ...vectors,
      size: part.size.map(Number),
      color: part.color.toLowerCase(),
    };
    if (part.shape === "cylinder") {
      if (!Number.isInteger(part.radialSegments) || part.radialSegments < 3 || part.radialSegments > 32) {
        throw new Error("Cylinder radialSegments must be between 3 and 32.");
      }
      result.radialSegments = part.radialSegments;
    }
    return result;
  });
  return { version: 1, parts };
}

function validatePosition(value, game) {
  if (value === undefined || value === null) return null;
  if (game !== "3d-world" || !value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Position is only supported for the 3D World.");
  }
  const position = {};
  for (const axis of ["x", "y", "z"]) {
    const coordinate = value[axis];
    if (typeof coordinate !== "number" || !Number.isFinite(coordinate) || Math.abs(coordinate) > 1_000_000) {
      throw new Error(`Invalid position coordinate: ${axis}.`);
    }
    position[axis] = coordinate;
  }
  return position;
}

function cleanRequiredText(value, maxLength, label) {
  if (typeof value !== "string" || !value.trim() || Array.from(value).length > maxLength) {
    throw new Error(`${label} must contain 1-${maxLength} characters.`);
  }
  const clean = Array.from(printable(value.trim())).slice(0, maxLength).join("");
  if (!clean) throw new Error(`${label} cannot be empty.`);
  return clean;
}

function validPlayerId(value) {
  return typeof value === "string" && PLAYER_ID_PATTERN.test(value);
}

export class PresenceChat {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith("/api/auth/")) return this.handleAuthRequest(request, path);
    if (path.startsWith("/api/economy/")) return this.handleEconomyRequest(request, path);
    const isPlayers = path === "/api/players" || path === "/_presence/players";
    const isChat = path === "/api/chat";
    const isPublishedCatalog = path === "/api/published-games";
    const publishedGameId = path.startsWith("/api/published-games/")
      ? path.slice("/api/published-games/".length)
      : null;
    const isPublishedGame = publishedGameId !== null;
    const isHealth = path === "/_presence/health" || path === "/health";
    const isLeave = path === "/_presence/leave";
    const isHeartbeat = path === "/_presence/heartbeat";

    if (
      !isPlayers && !isChat && !isPublishedCatalog && !isPublishedGame
      && !isHealth && !isLeave && !isHeartbeat
    ) {
      return jsonResponse(404, { error: "Unknown API endpoint." });
    }
    if (request.method === "OPTIONS") return emptyResponse();
    if (isHealth && request.method === "GET") {
      return jsonResponse(200, { ok: true, service: "presence" });
    }
    if ((isPlayers || isChat) && request.method === "GET") {
      return isPlayers ? this.getPlayers(url) : this.getMessages(url, request);
    }
    if (isPublishedCatalog && request.method === "GET") return this.getPublishedGames();
    if (isPublishedGame && request.method === "GET") return this.getPublishedGame(publishedGameId);
    if ((isPlayers || isChat || isLeave || isHeartbeat || isPublishedCatalog) && request.method === "POST") {
      return this.post(request, path);
    }
    return new Response(null, {
      status: 405,
      headers: {
        "Allow": isHealth || isPublishedGame ? "GET, OPTIONS" : "GET, POST, OPTIONS",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Player-Key",
        "Cache-Control": "no-store",
      },
    });
  }

  async handleEconomyRequest(request, path) {
    const origin = request.headers.get("Origin");
    const sameOrigin = origin && origin === new URL(request.url).origin;
    if (origin && !sameOrigin && !AUTH_ALLOWED_ORIGINS.has(origin)) {
      return authJsonResponse(403, { error: "Origin is not allowed." }, request);
    }
    if (request.method === "OPTIONS") return authOptionsResponse(request);

    const user = await this.getAuthenticatedUser(request);
    if (!user) return authJsonResponse(401, { error: "Not signed in." }, request);

    const balanceKey = `balance:${user.id}`;
    const readBalances = async (storage) => {
      const data = await storage.get(balanceKey);
      return {
        credits: Number.isFinite(data?.credits) ? data.credits : 0,
        tix: Number.isFinite(data?.tix) ? data.tix : 0,
      };
    };

    if (path === "/api/economy/balance" && request.method === "GET") {
      return authJsonResponse(200, await readBalances(this.ctx.storage), request);
    }
    if (request.method !== "POST") {
      return authJsonResponse(405, { error: "Method not allowed." }, request);
    }

    let payload;
    try {
      payload = await readJson(request);
    } catch (error) {
      return authJsonResponse(400, { error: `Invalid request: ${error.message}` }, request);
    }

    if (path === "/api/economy/demo-buy") {
      const allowed = new Set([100, 500, 1500, 5000]);
      const add = Number(payload.credits);
      if (!allowed.has(add)) return authJsonResponse(400, { error: "Invalid credit pack." }, request);
      const updated = await this.ctx.storage.transaction(async (storage) => {
        const b = await readBalances(storage);
        b.credits = Math.round((b.credits + add) * 100) / 100;
        await storage.put(balanceKey, b);
        return b;
      });
      return authJsonResponse(200, updated, request);
    }

    if (path === "/api/economy/convert") {
      const amount = Number(payload.credits);
      if (!Number.isFinite(amount) || amount < 100) {
        return authJsonResponse(400, { error: "Enter at least 100 Credits (100 Credits = 1 Tix)." }, request);
      }
      const result = await this.ctx.storage.transaction(async (storage) => {
        const b = await readBalances(storage);
        if (amount > b.credits) return { error: "Not enough Credits." };
        b.credits = Math.round((b.credits - amount) * 100) / 100;
        b.tix = Math.round((b.tix + amount / 100) * 100) / 100;
        await storage.put(balanceKey, b);
        return b;
      });
      if (result.error) return authJsonResponse(400, { error: result.error }, request);
      return authJsonResponse(200, result, request);
    }

    return authJsonResponse(404, { error: "Unknown economy endpoint." }, request);
  }

  async handleAuthRequest(request, path) {
    const origin = request.headers.get("Origin");
    const sameOrigin = origin && origin === new URL(request.url).origin;
    if (origin && !sameOrigin && !AUTH_ALLOWED_ORIGINS.has(origin)) {
      return authJsonResponse(403, { error: "Origin is not allowed." }, request);
    }
    if (request.method === "OPTIONS") return authOptionsResponse(request);
    if (!["/api/auth/register", "/api/auth/login", "/api/auth/me", "/api/auth/logout"].includes(path)) {
      return authJsonResponse(404, { error: "Unknown auth endpoint." }, request);
    }
    if (path === "/api/auth/me" && request.method === "GET") {
      const user = await this.getAuthenticatedUser(request);
      if (!user) return authJsonResponse(401, { error: "Not signed in." }, request);
      return authJsonResponse(200, { user: publicUser(user) }, request);
    }
    if (request.method !== "POST") {
      return authJsonResponse(405, { error: "Method not allowed." }, request);
    }
    let payload;
    try {
      payload = await readJson(request);
    } catch (error) {
      return authJsonResponse(400, { error: `Invalid request: ${error.message}` }, request);
    }
    if (path === "/api/auth/register") return this.registerUser(payload, request);
    if (path === "/api/auth/login") return this.loginUser(payload, request);
    return this.logoutUser(request);
  }

  async registerUser(payload, request) {
    const username = typeof payload.username === "string" ? payload.username.trim() : "";
    const password = payload.password;
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
      return authJsonResponse(400, { error: "Username must be 3-32 letters, numbers, dots, underscores, or hyphens." }, request);
    }
    if (typeof password !== "string" || Array.from(password).length < 8 || Array.from(password).length > 128) {
      return authJsonResponse(400, { error: "Password must be 8-128 characters." }, request);
    }
    if (await this.authRateLimited(request, "register", 5, 60 * 60 * 1000)) {
      return authJsonResponse(429, { error: "Too many registration attempts. Try again later." }, request);
    }

    const salt = randomToken().slice(0, 32);
    const passwordHash = await derivePasswordHash(password, salt);
    const user = {
      id: crypto.randomUUID(),
      username,
      salt,
      passwordHash,
      createdAt: new Date().toISOString(),
    };
    const usernameKey = `username:${username.toLowerCase()}`;
    const registered = await this.ctx.storage.transaction(async (storage) => {
      if (await storage.get(usernameKey)) return false;
      await storage.put(usernameKey, user.id);
      await storage.put(`user:${user.id}`, user);
      return true;
    });
    if (!registered) return authJsonResponse(409, { error: "Username is already registered." }, request);
    const token = await this.createSession(user);
    return authJsonResponse(
      201,
      { user: publicUser(user) },
      request,
      authCookie(request, token, AUTH_SESSION_TTL_MS / 1000),
    );
  }

  async loginUser(payload, request) {
    const username = typeof payload.username === "string" ? payload.username.trim() : "";
    const password = payload.password;
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username) || typeof password !== "string" || password.length > 128) {
      return authJsonResponse(401, { error: "Invalid username or password." }, request);
    }
    if (await this.authRateLimited(request, "login", 10, 60 * 1000)) {
      return authJsonResponse(429, { error: "Too many sign-in attempts. Try again shortly." }, request);
    }
    const userId = await this.ctx.storage.get(`username:${username.toLowerCase()}`);
    const user = userId ? await this.ctx.storage.get(`user:${userId}`) : null;
    const salt = user?.salt || "00000000000000000000000000000000";
    const candidateHash = await derivePasswordHash(password, salt);
    if (!user || !hashesMatch(candidateHash, user.passwordHash)) {
      return authJsonResponse(401, { error: "Invalid username or password." }, request);
    }
    const token = await this.createSession(user);
    return authJsonResponse(
      200,
      { user: publicUser(user) },
      request,
      authCookie(request, token, AUTH_SESSION_TTL_MS / 1000),
    );
  }

  async logoutUser(request) {
    const token = this.getCookie(request, AUTH_COOKIE_NAME);
    if (token) await this.ctx.storage.delete(`session:${await sha256Hex(token)}`);
    return authJsonResponse(
      200,
      { ok: true },
      request,
      `${AUTH_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    );
  }

  async createSession(user) {
    const token = randomToken();
    const tokenHash = await sha256Hex(token);
    await this.ctx.storage.put(`session:${tokenHash}`, {
      userId: user.id,
      expiresAt: Date.now() + AUTH_SESSION_TTL_MS,
    });
    return token;
  }

  async authRateLimited(request, action, limit, windowMs) {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const key = `auth-rate:${action}:${await sha256Hex(ip)}`;
    return this.ctx.storage.transaction(async (storage) => {
      const now = Date.now();
      let counter = await storage.get(key);
      if (!counter || now - counter.windowStartedAt >= windowMs) {
        counter = { count: 0, windowStartedAt: now };
      }
      if (counter.count >= limit) return true;
      counter.count += 1;
      await storage.put(key, counter);
      return false;
    });
  }

  async getAuthenticatedUser(request) {
    const token = this.getCookie(request, AUTH_COOKIE_NAME);
    if (!token) return null;
    const sessionKey = `session:${await sha256Hex(token)}`;
    const session = await this.ctx.storage.get(sessionKey);
    if (!session || session.expiresAt <= Date.now()) {
      if (session) await this.ctx.storage.delete(sessionKey);
      return null;
    }
    return this.ctx.storage.get(`user:${session.userId}`);
  }

  getCookie(request, name) {
    const prefix = `${name}=`;
    const cookie = (request.headers.get("Cookie") || "")
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    return cookie ? cookie.slice(prefix.length) : "";
  }

  async getPlayers(url) {
    const game = url.searchParams.get("game");
    if (game !== null && !validGame(game)) return jsonResponse(400, { error: "Invalid game id." });

    const players = await this.ctx.storage.transaction(async (storage) => {
      const state = (await storage.get(STATE_KEY)) || initialState();
      const now = Date.now();
      const activePlayers = state.players.filter((player) => now - player.lastSeen <= PRESENCE_TTL_MS);
      if (activePlayers.length !== state.players.length) {
        state.players = activePlayers;
        await storage.put(STATE_KEY, state);
      }
      return activePlayers
        .filter((player) => game === null || player.game === game)
        .map(({ lastSeen, playerKeyHash, ...player }) => player);
    });
    return jsonResponse(200, { players });
  }

  async getMessages(url, request) {
    const game = url.searchParams.get("game") ?? "3d-world";
    const scope = url.searchParams.get("scope") ?? "game";
    const server = url.searchParams.get("server") ?? "main";
    const afterValue = url.searchParams.get("after") ?? "0";
    const beforeValue = url.searchParams.get("before");
    const limitValue = url.searchParams.get("limit") ?? String(MAX_CHAT_HISTORY);
    const playerId = url.searchParams.get("playerId");
    const playerKey = request.headers.get("X-Player-Key") || "";
    if (
      !validGame(game)
      || !["server", "game", "platform"].includes(scope)
      || !SERVER_PATTERN.test(server)
      || !/^[+-]?\d+$/.test(afterValue)
      || (beforeValue !== null && !/^[+-]?\d+$/.test(beforeValue))
      || !/^\d+$/.test(limitValue)
      || (playerId !== null && !validPlayerId(playerId))
      || (playerKey !== "" && !PLAYER_KEY_PATTERN.test(playerKey))
    ) {
      return jsonResponse(400, { error: "Invalid chat query." });
    }
    const after = Number(afterValue);
    const before = beforeValue === null ? null : Number(beforeValue);
    const limit = Number(limitValue);
    if (
      !Number.isSafeInteger(after) || after < 0
      || (before !== null && (!Number.isSafeInteger(before) || before < 1))
      || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_CHAT_HISTORY
      || (before !== null && after !== 0)
    ) {
      return jsonResponse(400, { error: "Invalid chat query." });
    }
    const state = (await this.ctx.storage.get(STATE_KEY)) || initialState();
    const playerKeyHash = playerKey ? await sha256Hex(playerKey) : null;
    const authenticatedPlayer = playerKeyHash && playerId
      ? state.players.find((player) => (
        player.id === playerId
        && player.playerKeyHash
        && hashesMatch(playerKeyHash, player.playerKeyHash)
        && Date.now() - player.lastSeen <= PRESENCE_TTL_MS
      ))
      : null;
    const matchesScope = (message) => {
      const messageScope = message.scope ?? "game";
      if (messageScope !== scope) return false;
      if (scope === "platform") return true;
      if (message.game !== game) return false;
      return scope !== "server" || (message.server ?? "main") === server;
    };
    let messages = state.messages.filter((message) => {
      if (!matchesScope(message)) return false;
      if (message.recipientId) {
        const isSender = authenticatedPlayer
          && message.playerId === authenticatedPlayer.id
          && message.senderKeyHash === playerKeyHash;
        const isRecipient = authenticatedPlayer
          && message.recipientId === authenticatedPlayer.id
          && message.recipientKeyHash === playerKeyHash;
        if (!isSender && !isRecipient) return false;
      }
      if (before !== null) return message.sequence < before;
      return message.sequence > after;
    });
    if (before !== null || url.searchParams.get("latest") === "1") {
      messages = messages.slice(-limit);
    } else {
      messages = messages.slice(0, limit);
    }
    return jsonResponse(200, { messages });
  }

  async post(request, path) {
    let payload;
    try {
      payload = await readJson(
        request,
        path === "/api/published-games" ? MAX_PUBLISHED_GAME_BYTES : MAX_BODY_BYTES,
      );
    } catch (error) {
      return jsonResponse(400, { error: `Invalid request: ${error.message}` });
    }

    if (path === "/api/chat") return this.postChat(payload);
    if (path === "/api/published-games") return this.publishGame(request, payload);
    return this.postPlayer(payload, path);
  }

  async getPublishedGames() {
    const catalog = (await this.ctx.storage.get(PUBLISHED_CATALOG_KEY)) || [];
    return jsonResponse(200, { games: catalog });
  }

  async getPublishedGame(id) {
    if (!PUBLISHED_ID_PATTERN.test(id)) return jsonResponse(400, { error: "Invalid game id." });
    const game = await this.ctx.storage.get(`published-game:${id}`);
    if (!game) return jsonResponse(404, { error: "Published game not found." });
    const allowSourceView = Boolean(game.allowSourceView);
    return jsonResponse(200, {
      game: allowSourceView
        ? game
        : {
            id: game.id,
            name: game.name,
            description: game.description,
            author: game.author,
            allowSourceView: false,
            createdAt: game.createdAt,
            updatedAt: game.updatedAt,
            scene: null,
          },
    });
  }

  async publishGame(request, payload) {
    const user = await this.getAuthenticatedUser(request);
    if (!user) return authJsonResponse(401, { error: "Sign in before publishing a game." }, request);
    const project = payload.project;
    if (
      !project || typeof project !== "object" || Array.isArray(project)
      || !project.scene || typeof project.scene !== "object" || Array.isArray(project.scene)
      || project.scene.version !== 1 || !Array.isArray(project.scene.items)
      || project.scene.items.length > 1000
      || (project.scene.scripts !== undefined && !Array.isArray(project.scene.scripts))
    ) {
      return jsonResponse(400, { error: "A version 1 Studio project is required." });
    }

    let name;
    try {
      name = cleanRequiredText(payload.name, 60, "Game name");
    } catch (error) {
      return jsonResponse(400, { error: error.message });
    }
    const author = user.username;
    const description = typeof payload.description === "string"
      ? printable(payload.description.trim()).slice(0, 500)
      : "";
    const sourceProjectId = typeof payload.sourceProjectId === "string"
      ? payload.sourceProjectId.slice(0, 80)
      : "";
    const allowSourceView = Boolean(payload.allowSourceView);
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const game = {
      id,
      name,
      description,
      author,
      sourceProjectId,
      allowSourceView,
      createdAt: timestamp,
      updatedAt: timestamp,
      scene: project.scene,
    };
    if (new TextEncoder().encode(JSON.stringify(game)).byteLength > MAX_PUBLISHED_GAME_BYTES) {
      return jsonResponse(413, { error: "Published game must be smaller than 512 KB." });
    }

    const metadata = {
      id,
      name,
      description,
      author,
      allowSourceView,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const stored = await this.ctx.storage.transaction(async (storage) => {
      const catalog = (await storage.get(PUBLISHED_CATALOG_KEY)) || [];
      if (catalog.length >= MAX_PUBLISHED_GAMES) return false;
      catalog.unshift(metadata);
      await storage.put(PUBLISHED_CATALOG_KEY, catalog);
      await storage.put(`published-game:${id}`, game);
      return true;
    });
    if (!stored) return jsonResponse(429, { error: "The public game catalog is full." });
    return jsonResponse(201, { game: metadata });
  }

  async postPlayer(payload, path) {
    const playerId = payload.id;
    if (!validPlayerId(playerId)) return jsonResponse(400, { error: "Invalid player id." });
    if (payload.playerKey !== undefined && (
      typeof payload.playerKey !== "string" || !PLAYER_KEY_PATTERN.test(payload.playerKey)
    )) {
      return jsonResponse(400, { error: "Invalid player key." });
    }
    const playerKeyHash = payload.playerKey ? await sha256Hex(payload.playerKey) : null;
    const action = payload.action || "heartbeat";
    if (action === "leave" || path === "/_presence/leave") {
      const removed = await this.ctx.storage.transaction(async (storage) => {
        const state = (await storage.get(STATE_KEY)) || initialState();
        const player = state.players.find((entry) => entry.id === playerId);
        if (
          player?.playerKeyHash
          && (!playerKeyHash || !hashesMatch(playerKeyHash, player.playerKeyHash))
        ) return false;
        state.players = state.players.filter((player) => player.id !== playerId);
        await storage.put(STATE_KEY, state);
        return true;
      });
      if (!removed) return jsonResponse(403, { error: "Player session key does not match." });
      return jsonResponse(200, { ok: true });
    }
    if (action !== "heartbeat") {
      return jsonResponse(400, { error: "Action must be heartbeat or leave." });
    }

    let name;
    try {
      name = cleanRequiredText(payload.name, 40, "Player name");
    } catch (error) {
      return jsonResponse(400, { error: error.message });
    }
    const game = payload.game;
    if (!validGame(game)) return jsonResponse(400, { error: "Invalid game id." });
    const server = payload.server ?? "main";
    if (typeof server !== "string" || !SERVER_PATTERN.test(server)) {
      return jsonResponse(400, { error: "Invalid game server id." });
    }

    let position;
    let avatar;
    try {
      position = validatePosition(payload.position, game);
      avatar = validateAvatar(payload.avatar);
    } catch (error) {
      return jsonResponse(400, { error: error.message });
    }

    const updated = await this.ctx.storage.transaction(async (storage) => {
      const state = (await storage.get(STATE_KEY)) || initialState();
      const index = state.players.findIndex((entry) => entry.id === playerId);
      const existing = index === -1 ? null : state.players[index];
      if (
        existing?.playerKeyHash
        && playerKeyHash
        && !hashesMatch(playerKeyHash, existing.playerKeyHash)
      ) return false;
      const player = {
        id: playerId,
        name,
        game,
        server,
        position,
        avatar,
        ...(playerKeyHash || existing?.playerKeyHash
          ? { playerKeyHash: playerKeyHash || existing.playerKeyHash }
          : {}),
        lastSeen: Date.now(),
      };
      if (index === -1) state.players.push(player);
      else state.players[index] = player;
      state.players = state.players.filter((entry) => Date.now() - entry.lastSeen <= PRESENCE_TTL_MS);
      await storage.put(STATE_KEY, state);
      return true;
    });
    if (!updated) return jsonResponse(403, { error: "Player session key does not match." });
    return jsonResponse(200, { ok: true });
  }

  async postChat(payload) {
    if (!validPlayerId(payload.id)) return jsonResponse(400, { error: "Invalid player id." });

    let name;
    let text;
    try {
      name = cleanRequiredText(payload.name, 40, "Player name");
      text = cleanRequiredText(payload.text, 240, "Chat message");
    } catch (error) {
      return jsonResponse(400, { error: error.message });
    }
    if (!validGame(payload.game)) return jsonResponse(400, { error: "Invalid game id." });
    const kind = payload.kind === undefined ? "chat" : payload.kind;
    if (kind !== "chat" && kind !== "death") {
      return jsonResponse(400, { error: "Invalid chat message type." });
    }
    const scope = payload.scope ?? "game";
    const server = payload.server ?? "main";
    const recipientId = payload.recipientId;
    if (payload.playerKey !== undefined && (
      typeof payload.playerKey !== "string" || !PLAYER_KEY_PATTERN.test(payload.playerKey)
    )) {
      return jsonResponse(400, { error: "Invalid player key." });
    }
    if (
      !["server", "game", "platform"].includes(scope)
      || typeof server !== "string" || !SERVER_PATTERN.test(server)
      || (recipientId !== undefined && (!validPlayerId(recipientId) || recipientId === payload.id))
    ) {
      return jsonResponse(400, { error: "Invalid chat destination." });
    }

    const result = await this.ctx.storage.transaction(async (storage) => {
      const state = (await storage.get(STATE_KEY)) || initialState();
      let recipient = null;
      let sender = null;
      if (recipientId) {
        const playerKeyHash = payload.playerKey ? await sha256Hex(payload.playerKey) : null;
        sender = state.players.find((player) => (
          player.id === payload.id
          && player.playerKeyHash
          && playerKeyHash
          && hashesMatch(playerKeyHash, player.playerKeyHash)
          && Date.now() - player.lastSeen <= PRESENCE_TTL_MS
        ));
        if (!sender) {
          return { error: "A valid player session is required to send a whisper.", status: 403 };
        }
        recipient = state.players.find((player) => (
          player.id === recipientId
          && player.playerKeyHash
          && Date.now() - player.lastSeen <= PRESENCE_TTL_MS
          && (
            scope === "platform"
            || (player.game === payload.game && (scope !== "server" || (player.server ?? "main") === server))
          )
        ));
        if (!recipient) {
          return { error: "That player is no longer available in this chat.", status: 404 };
        }
      }
      const entry = {
        sequence: state.nextSequence,
        playerId: payload.id,
        name,
        game: payload.game,
        scope,
        server,
        text,
        kind,
        timestamp: Date.now() / 1000,
      };
      if (recipient) {
        entry.recipientId = recipient.id;
        entry.recipientName = recipient.name;
        entry.senderKeyHash = sender.playerKeyHash;
        entry.recipientKeyHash = recipient.playerKeyHash;
      }
      state.nextSequence += 1;
      state.messages.push(entry);
      if (state.messages.length > MAX_CHAT_HISTORY) {
        state.messages.splice(0, state.messages.length - MAX_CHAT_HISTORY);
      }
      await storage.put(STATE_KEY, state);
      return { message: entry };
    });
    if (result.error) return jsonResponse(result.status, { error: result.error });
    return jsonResponse(200, { message: result.message });
  }
}

const API_PATHS = new Set([
  "/api/players",
  "/api/chat",
  "/_presence/players",
  "/_presence/heartbeat",
  "/_presence/leave",
  "/_presence/health",
  "/health",
]);
const isPublishedGamePath = (path) => /^\/api\/published-games\/[^/]+$/.test(path);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (
      API_PATHS.has(url.pathname)
      || url.pathname.startsWith("/api/auth/")
      || url.pathname.startsWith("/api/economy/")
      || url.pathname === "/api/published-games"
      || isPublishedGamePath(url.pathname)
    ) {
      const id = env.PRESENCE_CHAT.idFromName("global");
      return env.PRESENCE_CHAT.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};