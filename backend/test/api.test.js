import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import Database from "better-sqlite3";

let server;
let directory;
let baseURL;
let firstAccount;
let secondAccount;

async function request(path, { method = "GET", body, token } = {}) {
  const response = await fetch(`${baseURL}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, data: await response.json() };
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "nexusgram-api-"));
  const port = 45000 + Math.floor(Math.random() * 15000);
  baseURL = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["src/server.js"], {
    cwd: new URL("..", import.meta.url),
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      JWT_SECRET: "isolated-api-test-secret",
      DATABASE_PATH: join(directory, "nexus.db")
    },
    stdio: "ignore"
  });

  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (server.exitCode !== null) throw new Error("API test server exited before starting");
    try {
      const health = await request("/api/health");
      if (health.data.ok) return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  throw new Error("API test server did not start");
});

after(async () => {
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await new Promise(resolve => server.once("exit", resolve));
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("registration needs nickname, username and a valid password; phone is ignored", async () => {
  assert.equal((await request("/api/auth/register", {
    method: "POST",
    body: { name: "Nick", username: "bad name", password: "password123" }
  })).status, 400);

  assert.equal((await request("/api/auth/register", {
    method: "POST",
    body: { name: "Nick", username: "validname", password: "short" }
  })).status, 400);

  const result = await request("/api/auth/register", {
    method: "POST",
    body: { name: "First Nick", username: "@First_User", password: "password123", phone: "+15550000000" }
  });
  assert.equal(result.status, 201);
  assert.equal(result.data.user.username, "first_user");
  assert.equal("phone" in result.data.user, false);
  firstAccount = result.data;

  const duplicate = await request("/api/auth/register", {
    method: "POST",
    body: { name: "Another Nick", username: "first_user", password: "password123" }
  });
  assert.equal(duplicate.status, 409);

  const db = new Database(join(directory, "nexus.db"), { readonly: true });
  assert.equal(db.pragma("table_info(users)").some(column => column.name === "phone"), false);
  db.close();
});

test("username-only sign-in and profile responses never expose phone", async () => {
  const login = await request("/api/auth/login", {
    method: "POST",
    body: { login: "FIRST_USER", password: "password123" }
  });
  assert.equal(login.status, 200);
  assert.equal("phone" in login.data.user, false);
  assert.equal((await request("/api/auth/login", {
    method: "POST",
    body: { login: "+15550000000", password: "password123" }
  })).status, 401);

  const profile = await request("/api/me", { token: login.data.token });
  assert.equal(profile.status, 200);
  assert.equal("phone" in profile.data, false);
  const updated = await request("/api/me", {
    method: "PATCH",
    token: login.data.token,
    body: { name: "Changed Nick", username: "changed_user", phone: "+15559999999" }
  });
  assert.equal(updated.data.name, "Changed Nick");
  assert.equal(updated.data.username, "changed_user");
  assert.equal("phone" in updated.data, false);
});

test("direct chats persist and deliver messages", async () => {
  const second = await request("/api/auth/register", {
    method: "POST",
    body: { name: "Second Nick", username: "second_user", password: "password123" }
  });
  assert.equal(second.status, 201);
  secondAccount = second.data;

  const chat = await request("/api/chats/direct", {
    method: "POST",
    token: firstAccount.token,
    body: { userId: secondAccount.user.id }
  });
  assert.equal(chat.status, 201);

  const sent = await request(`/api/chats/${chat.data.id}/messages`, {
    method: "POST",
    token: firstAccount.token,
    body: { body: "Hello from an API test" }
  });
  assert.equal(sent.status, 201);
  const history = await request(`/api/chats/${chat.data.id}/messages`, { token: secondAccount.token });
  assert.equal(history.data[0].body, "Hello from an API test");

  const liveConnection = new WebSocket(
    `${baseURL.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(secondAccount.token)}`
  );
  await new Promise((resolve, reject) => {
    liveConnection.once("open", resolve);
    liveConnection.once("error", reject);
  });
  const liveMessage = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for realtime message")), 2000);
    liveConnection.once("message", data => {
      clearTimeout(timeout);
      resolve(JSON.parse(data.toString()));
    });
  });
  const sentLive = await request(`/api/chats/${chat.data.id}/messages`, {
    method: "POST",
    token: firstAccount.token,
    body: { body: "Live delivery test" }
  });
  assert.equal(sentLive.status, 201);
  assert.equal((await liveMessage).message.body, "Live delivery test");
  liveConnection.close();
});
