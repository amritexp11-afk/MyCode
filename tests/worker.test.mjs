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

  async transaction(callback) {
    return callback(this);
  }
}

function createApi() {
  return new PresenceChat({ storage: new MemoryStorage() });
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
    players: [{ id: "player_123", name: "Player", game: "3d-world", position: null, avatar: null }],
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

test("publishing stores a project and exposes its public catalog entry", async () => {
  const api = createApi();
  const response = await api.fetch(new Request("https://example.test/api/published-games", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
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

test("unsupported methods return 405 and Worker routes API separately from assets", async () => {
  const api = createApi();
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
  assert.equal(await (await worker.fetch(new Request("https://example.test/Home.html"), {
    PRESENCE_CHAT: namespace,
    ASSETS: assets,
  })).text(), "asset");
  assert.equal(assetRequest.url, "https://example.test/Home.html");
});
