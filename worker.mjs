const STATE_KEY = "api-state";
const PRESENCE_TTL_MS = 45_000;
const PLAYER_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const GAME_PATTERN = /^[A-Za-z0-9_-]{1,48}$/;
const AVATAR_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const MAX_BODY_BYTES = 8192;

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function emptyResponse() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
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

async function readJson(request) {
  const contentLength = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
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
    if (size > MAX_BODY_BYTES) {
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
    const isPlayers = path === "/api/players" || path === "/_presence/players";
    const isChat = path === "/api/chat";
    const isHealth = path === "/_presence/health" || path === "/health";
    const isLeave = path === "/_presence/leave";
    const isHeartbeat = path === "/_presence/heartbeat";

    if (!isPlayers && !isChat && !isHealth && !isLeave && !isHeartbeat) {
      return jsonResponse(404, { error: "Unknown API endpoint." });
    }
    if (request.method === "OPTIONS") return emptyResponse();
    if (isHealth && request.method === "GET") {
      return jsonResponse(200, { ok: true, service: "presence" });
    }
    if ((isPlayers || isChat) && request.method === "GET") {
      return isPlayers ? this.getPlayers(url) : this.getMessages(url);
    }
    if ((isPlayers || isChat || isLeave || isHeartbeat) && request.method === "POST") {
      return this.post(request, path);
    }
    return new Response(null, {
      status: 405,
      headers: {
        "Allow": isHealth ? "GET, OPTIONS" : "GET, POST, OPTIONS",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Cache-Control": "no-store",
      },
    });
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
        .map(({ lastSeen, ...player }) => player);
    });
    return jsonResponse(200, { players });
  }

  async getMessages(url) {
    const game = url.searchParams.get("game") ?? "3d-world";
    const afterValue = url.searchParams.get("after") ?? "0";
    if (!validGame(game) || !/^[+-]?\d+$/.test(afterValue)) {
      return jsonResponse(400, { error: "Invalid chat query." });
    }
    const after = Number(afterValue);
    if (!Number.isSafeInteger(after) || after < 0) {
      return jsonResponse(400, { error: "Invalid chat query." });
    }
    const state = (await this.ctx.storage.get(STATE_KEY)) || initialState();
    const messages = state.messages.filter((message) => message.game === game && message.sequence > after);
    return jsonResponse(200, { messages });
  }

  async post(request, path) {
    let payload;
    try {
      payload = await readJson(request);
    } catch (error) {
      return jsonResponse(400, { error: `Invalid request: ${error.message}` });
    }

    if (path === "/api/chat") return this.postChat(payload);
    return this.postPlayer(payload, path);
  }

  async postPlayer(payload, path) {
    const playerId = payload.id;
    if (!validPlayerId(playerId)) return jsonResponse(400, { error: "Invalid player id." });
    const action = payload.action || "heartbeat";
    if (action === "leave" || path === "/_presence/leave") {
      await this.ctx.storage.transaction(async (storage) => {
        const state = (await storage.get(STATE_KEY)) || initialState();
        state.players = state.players.filter((player) => player.id !== playerId);
        await storage.put(STATE_KEY, state);
      });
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

    let position;
    let avatar;
    try {
      position = validatePosition(payload.position, game);
      avatar = validateAvatar(payload.avatar);
    } catch (error) {
      return jsonResponse(400, { error: error.message });
    }

    await this.ctx.storage.transaction(async (storage) => {
      const state = (await storage.get(STATE_KEY)) || initialState();
      const player = { id: playerId, name, game, position, avatar, lastSeen: Date.now() };
      const index = state.players.findIndex((entry) => entry.id === playerId);
      if (index === -1) state.players.push(player);
      else state.players[index] = player;
      state.players = state.players.filter((entry) => Date.now() - entry.lastSeen <= PRESENCE_TTL_MS);
      await storage.put(STATE_KEY, state);
    });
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

    const message = await this.ctx.storage.transaction(async (storage) => {
      const state = (await storage.get(STATE_KEY)) || initialState();
      const entry = {
        sequence: state.nextSequence,
        playerId: payload.id,
        name,
        game: payload.game,
        text,
        kind,
        timestamp: Date.now() / 1000,
      };
      state.nextSequence += 1;
      state.messages.push(entry);
      if (state.messages.length > 500) state.messages.splice(0, state.messages.length - 500);
      await storage.put(STATE_KEY, state);
      return entry;
    });
    return jsonResponse(200, { message });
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (API_PATHS.has(url.pathname)) {
      const id = env.PRESENCE_CHAT.idFromName("global");
      return env.PRESENCE_CHAT.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
