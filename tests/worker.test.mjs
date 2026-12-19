import assert from "node:assert/strict";
import test from "node:test";
import worker, { PresenceChat } from "../worker.mjs";

class MemoryStorage {
  values = new Map();

  async get(key) {
    return this.values.get(key);
  }

  async put(key, value) {
    this.values.set(key, structuredClone(value));
  }

  async delete(key) {
    this.values.delete(key);
  }

  async transaction(callback) {
    return callback(this);
  }
}

function createApi() {
  return new PresenceChat({ storage: new MemoryStorage() });
}

async function registerUser(api, username = "TestUser", password = "correct horse battery") {
  const response = await api.fetch(new Request("https://example.test/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ username, password }),
  }));
  return { response, cookie: response.headers.get("Set-Cookie")?.split(";")[0] };
}

test("players supports heartbeat POST and listing GET", async () => {
  const api = createApi();
  const heartbeat = await api.fetch(new Request("https://example.test/api/players", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ id: "player_123", name: "Player", game: "3d-world" }),
  }));
  assert.equal(heartbeat.status, 200);

  const response = await api.fetch(new Request("https://example.test/api/players?game=3d-world"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    players: [{ id: "player_123", name: "Player", game: "3d-world", server: "main", position: null, avatar: null }],
  });
});

test("chat POST assigns a sequence returned by GET", async () => {
  const api = createApi();
  const posted = await api.fetch(new Request("https://example.test/api/chat", {
    method: "POST",
    body: JSON.stringify({ id: "player_123", name: "Player", game: "3d-world", text: "Hello" }),
  }));
  assert.equal(posted.status, 200);
  assert.equal((await posted.json()).message.sequence, 1);

  const polled = await api.fetch(new Request("https://example.test/api/chat?game=3d-world&after=0"));
  assert.equal((await polled.json()).messages.length, 1);
});

test("chat scopes separate game servers and paginate bounded history", async () => {
  const api = createApi();
  const post = async (message) => api.fetch(new Request("https://example.test/api/chat", {
    method: "POST",
    body: JSON.stringify({
      id: "player_123",
      name: "Player",
      game: "3d-world",
      ...message,
    }),
  }));
  await post({ scope: "server", server: "alpha", text: "Server message" });
  await post({ scope: "game", server: "beta", text: "Game message one" });
  await post({ scope: "game", server: "beta", text: "Game message two" });
  await post({ scope: "platform", text: "Platform message" });

  const serverResponse = await api.fetch(new Request(
    "https://example.test/api/chat?game=3d-world&scope=server&server=alpha&latest=1&limit=1",
  ));
  assert.deepEqual((await serverResponse.json()).messages.map((message) => message.text), ["Server message"]);

  const latestGameResponse = await api.fetch(new Request(
    "https://example.test/api/chat?game=3d-world&scope=game&latest=1&limit=1",
  ));
  const latestGameMessages = (await latestGameResponse.json()).messages;
  assert.deepEqual(latestGameMessages.map((message) => message.text), ["Game message two"]);

  const olderGameResponse = await api.fetch(new Request(
    `https://example.test/api/chat?game=3d-world&scope=game&before=${latestGameMessages[0].sequence}&limit=1`,
  ));
  assert.deepEqual((await olderGameResponse.json()).messages.map((message) => message.text), ["Game message one"]);

  const platformResponse = await api.fetch(new Request(
    "https://example.test/api/chat?game=snake&scope=platform&latest=1&limit=10",
  ));
  assert.deepEqual((await platformResponse.json()).messages.map((message) => message.text), ["Platform message"]);

  const excessiveHistory = await api.fetch(new Request(
    "https://example.test/api/chat?game=3d-world&scope=game&limit=501",
  ));
  assert.equal(excessiveHistory.status, 400);
});

test("whispers are visible only to the sender and an online recipient in scope", async () => {
  const api = createApi();
  const playerKeys = new Map([
    ["player_sender", "a".repeat(64)],
    ["player_target", "b".repeat(64)],
    ["player_other", "c".repeat(64)],
  ]);
  for (const [id, name, game, server] of [
    ["player_sender", "Sender", "3d-world", "alpha"],
    ["player_target", "Target", "3d-world", "alpha"],
    ["player_other", "Other", "3d-world", "alpha"],
  ]) {
    const response = await api.fetch(new Request("https://example.test/api/players", {
      method: "POST",
      body: JSON.stringify({ id, name, game, server, playerKey: playerKeys.get(id) }),
    }));
    assert.equal(response.status, 200);
  }

  const publicPlayers = await api.fetch(new Request("https://example.test/api/players?game=3d-world"));
  const publicPlayer = (await publicPlayers.json()).players[0];
  assert.equal("playerKeyHash" in publicPlayer, false);

  const posted = await api.fetch(new Request("https://example.test/api/chat", {
    method: "POST",
    body: JSON.stringify({
      id: "player_sender",
      playerKey: playerKeys.get("player_sender"),
      name: "Sender",
      game: "3d-world",
      server: "alpha",
      scope: "server",
      recipientId: "player_target",
      text: "Meet me here!",
    }),
  }));
  assert.equal(posted.status, 200);

  const getFor = async (playerId) => {
    const response = await api.fetch(new Request(
      `https://example.test/api/chat?game=3d-world&scope=server&server=alpha&playerId=${playerId}`,
      { headers: { "X-Player-Key": playerKeys.get(playerId) } },
    ));
    return (await response.json()).messages;
  };
  assert.equal((await getFor("player_sender")).length, 1);
  assert.equal((await getFor("player_target")).length, 1);
  assert.equal((await getFor("player_other")).length, 0);

  const legacyHeartbeat = await api.fetch(new Request("https://example.test/api/players", {
    method: "POST",
    body: JSON.stringify({
      id: "player_target",
      name: "Target",
      game: "3d-world",
      server: "alpha",
    }),
  }));
  assert.equal(legacyHeartbeat.status, 200);
  assert.equal((await getFor("player_target")).length, 1);

  const withoutPlayerId = await api.fetch(new Request(
    "https://example.test/api/chat?game=3d-world&scope=server&server=alpha",
  ));
  assert.equal((await withoutPlayerId.json()).messages.length, 0);

  const wrongPlayerKey = await api.fetch(new Request(
    "https://example.test/api/chat?game=3d-world&scope=server&server=alpha&playerId=player_target",
    { headers: { "X-Player-Key": playerKeys.get("player_other") } },
  ));
  assert.equal((await wrongPlayerKey.json()).messages.length, 0);

  const hijack = await api.fetch(new Request("https://example.test/api/players", {
    method: "POST",
    body: JSON.stringify({
      id: "player_target",
      playerKey: playerKeys.get("player_other"),
      name: "Impersonator",
      game: "3d-world",
      server: "alpha",
    }),
  }));
  assert.equal(hijack.status, 403);

  const unavailable = await api.fetch(new Request("https://example.test/api/chat", {
    method: "POST",
    body: JSON.stringify({
      id: "player_sender",
      playerKey: playerKeys.get("player_sender"),
      name: "Sender",
      game: "3d-world",
      server: "beta",
      scope: "server",
      recipientId: "player_target",
      text: "Wrong server",
    }),
  }));
  assert.equal(unavailable.status, 404);
});

test("publishing stores a project and exposes its public catalog entry", async () => {
  const api = createApi();
  const anonymousPublish = await api.fetch(new Request("https://example.test/api/published-games", {
    method: "POST",
    body: JSON.stringify({
      name: "Anonymous",
      project: { scene: { version: 1, items: [] } },
    }),
  }));
  assert.equal(anonymousPublish.status, 401);

  const { response: registered, cookie } = await registerUser(api);
  assert.equal(registered.status, 201);
  const response = await api.fetch(new Request("https://example.test/api/published-games", {
    method: "POST",
    headers: { "Content-Type": "text/plain", Cookie: cookie },
    body: JSON.stringify({
      name: "Test World",
      description: "A test game",
      author: "Creator",
      sourceProjectId: "local-project",
      project: { id: "local-project", scene: { version: 1, items: [], scripts: [] } },
    }),
  }));
  assert.equal(response.status, 201);
  const published = (await response.json()).game;

  const catalog = await api.fetch(new Request("https://example.test/api/published-games"));
  assert.equal((await catalog.json()).games[0].id, published.id);
  const details = await api.fetch(new Request(`https://example.test/api/published-games/${published.id}`));
  assert.deepEqual((await details.json()).game.scene, { version: 1, items: [], scripts: [] });
});

test("auth returns safe user details, stores a password hash, and uses an HttpOnly session cookie", async () => {
  const api = createApi();
  const password = "correct horse battery";
  const { response: registered, cookie } = await registerUser(api, "SecureUser", password);
  assert.equal(registered.status, 201);
  const registration = await registered.json();
  assert.equal(registration.user.username, "SecureUser");
  assert.equal(typeof registration.user.id, "string");
  assert.equal("password" in registration.user, false);
  assert.equal("passwordHash" in registration.user, false);
  assert.match(registered.headers.get("Set-Cookie"), /HttpOnly/);
  assert.match(registered.headers.get("Set-Cookie"), /Secure/);

  const storedUser = [...api.ctx.storage.values.entries()]
    .find(([key]) => key.startsWith("user:"))?.[1];
  assert.ok(storedUser);
  assert.notEqual(storedUser.passwordHash, password);
  assert.equal("password" in storedUser, false);

  const currentUser = await api.fetch(new Request("https://example.test/api/auth/me", {
    headers: { Cookie: cookie },
  }));
  assert.equal((await currentUser.json()).user.id, registration.user.id);

  const rejectedLogin = await api.fetch(new Request("https://example.test/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "SecureUser", password: "wrong password" }),
  }));
  assert.equal(rejectedLogin.status, 401);

  const signedIn = await api.fetch(new Request("https://example.test/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "SecureUser", password }),
  }));
  assert.equal(signedIn.status, 200);
  assert.match(signedIn.headers.get("Set-Cookie"), /HttpOnly/);

  const logout = await api.fetch(new Request("https://example.test/api/auth/logout", {
    method: "POST",
    headers: { Cookie: cookie },
    body: "{}",
  }));
  assert.equal(logout.status, 200);
  const afterLogout = await api.fetch(new Request("https://example.test/api/auth/me", {
    headers: { Cookie: cookie },
  }));
  assert.equal(afterLogout.status, 401);
});

test("unsupported methods return 405 and Worker routes API separately from assets", async () => {
  const api = createApi();
  const chatPreflight = await api.fetch(new Request("https://example.test/api/chat", {
    method: "OPTIONS",
    headers: { "Access-Control-Request-Headers": "content-type,x-player-key" },
  }));
  assert.equal(chatPreflight.status, 204);
  assert.match(chatPreflight.headers.get("Access-Control-Allow-Headers"), /X-Player-Key/i);

  const response = await api.fetch(new Request("https://example.test/api/players", { method: "PUT" }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET, POST, OPTIONS");

  let assetRequest;
  const assets = { fetch: async (request) => { assetRequest = request; return new Response("asset"); } };
  const namespace = {
    idFromName: (name) => name,
    get: () => ({ fetch: async (request) => new Response(new URL(request.url).pathname) }),
  };
  assert.equal(await (await worker.fetch(new Request("https://example.test/api/chat"), {
    PRESENCE_CHAT: namespace,
    ASSETS: assets,
  })).text(), "/api/chat");
  assert.equal(await (await worker.fetch(new Request("https://example.test/api/published-games"), {
    PRESENCE_CHAT: namespace,
    ASSETS: assets,
  })).text(), "/api/published-games");
  assert.equal(await (await worker.fetch(new Request("https://example.test/api/auth/me"), {
    PRESENCE_CHAT: namespace,
    ASSETS: assets,
  })).text(), "/api/auth/me");
  assert.equal(await (await worker.fetch(new Request("https://example.test/Home.html"), {
    PRESENCE_CHAT: namespace,
    ASSETS: assets,
  })).text(), "asset");
  assert.equal(assetRequest.url, "https://example.test/Home.html");
});
