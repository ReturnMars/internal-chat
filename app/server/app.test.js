// @vitest-environment node

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { get } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";
import WebSocket from "ws";

import { createAppServer } from "./app.js";

const cleanups = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function fixture(rooms = [], options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "internal-chat-"));
  const staticDir = path.join(root, "dist");
  await import("node:fs/promises").then(({ mkdir }) =>
    mkdir(path.join(staticDir, "assets"), { recursive: true }),
  );
  await writeFile(path.join(staticDir, "index.html"), "<h1>app</h1>");
  await writeFile(path.join(staticDir, "assets", "app.js"), "console.log('app')");
  await writeFile(path.join(root, "secret.txt"), "do not expose");

  const server = createAppServer({ staticDir, rooms, ...options });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  cleanups.push(() => new Promise((resolve) => server.close(resolve)));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  return address.port;
}

async function openClient(port) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  cleanups.push(async () => socket.terminate());

  const messages = [];
  const waiters = [];
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else messages.push(message);
  });

  return {
    socket,
    async next(type) {
      while (true) {
        const message = messages.length
          ? messages.shift()
          : await new Promise((resolve) => waiters.push(resolve));
        if (!type || message.type === type) return message;
      }
    },
  };
}

function request(port, requestPath) {
  return new Promise((resolve, reject) => {
    get({ host: "127.0.0.1", port, path: requestPath }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () =>
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        }),
      );
    }).on("error", reject);
  });
}

describe("static app server", () => {
  it("serves the app without allowing paths outside the build directory", async () => {
    const port = await fixture();

    expect(await request(port, "/")).toMatchObject({
      status: 200,
      body: "<h1>app</h1>",
    });
    expect(await request(port, "/room-a")).toMatchObject({ status: 200, body: "<h1>app</h1>" });
    expect(await request(port, "/assets/app.js")).toMatchObject({
      status: 200,
      body: "console.log('app')",
    });
    expect(await request(port, "/%2e%2e/secret.txt")).toMatchObject({ status: 404 });
    expect(await request(port, "/%E0%A4%A")).toMatchObject({ status: 400 });
    expect(await request(port, "/assets/missing.js")).toMatchObject({ status: 404 });
  });
});

describe("signaling server", () => {
  it("ignores malformed messages and derives the sender from the connection", async () => {
    const port = await fixture();
    const alice = await openClient(port);
    const bob = await openClient(port);

    alice.socket.send("not json");
    alice.socket.send(JSON.stringify({ type: "join" }));
    bob.socket.send(JSON.stringify({ type: "join" }));

    const aliceRegistration = await alice.next("registered");
    const bobRegistration = await bob.next("registered");
    await alice.next("users");

    bob.socket.send(
      JSON.stringify({
        type: "offer",
        from: "spoofed-id",
        targetId: aliceRegistration.id,
        description: { type: "offer", sdp: "v=0" },
      }),
    );

    expect(await alice.next("offer")).toEqual({
      type: "offer",
      from: bobRegistration.id,
      description: { type: "offer", sdp: "v=0" },
    });
  });

  it("rejects a bad room password instead of falling back to the default channel", async () => {
    const passwordHash = createHash("md5").update("secret").digest("hex");
    const port = await fixture([
      { roomId: "team", pwd: passwordHash, turns: [{ urls: "turn:test" }] },
    ]);
    const rejected = await openClient(port);

    rejected.socket.send(JSON.stringify({ type: "join", roomId: "team", password: "wrong" }));

    expect(await rejected.next("error")).toEqual({ type: "error", code: "room_auth_failed" });

    const accepted = await openClient(port);
    accepted.socket.send(JSON.stringify({ type: "join", roomId: "team", password: "secret" }));
    expect(await accepted.next("registered")).toMatchObject({
      type: "registered",
      roomId: "team",
      turns: [{ urls: "turn:test" }],
    });
  });

  it("adds temporary TURN credentials only after room authentication", async () => {
    const passwordHash = createHash("md5").update("secret").digest("hex");
    const getTurnIceServers = (peerId) => [
      {
        urls: ["turn:stun.sneezio.com:3478?transport=udp"],
        username: `expires:${peerId}`,
        credential: "temporary",
      },
    ];
    const roomPort = await fixture(
      [
        {
          roomId: "team",
          pwd: passwordHash,
          turns: [{ urls: "stun:stun.sneezio.com:3478" }],
        },
      ],
      { getTurnIceServers },
    );
    const roomClient = await openClient(roomPort);

    roomClient.socket.send(JSON.stringify({ type: "join", roomId: "team", password: "secret" }));
    const registration = await roomClient.next("registered");

    expect(registration.turns).toEqual([
      { urls: "stun:stun.sneezio.com:3478" },
      {
        urls: ["turn:stun.sneezio.com:3478?transport=udp"],
        username: `expires:${registration.id}`,
        credential: "temporary",
      },
    ]);

    const publicPort = await fixture([], { getTurnIceServers });
    const publicClient = await openClient(publicPort);
    publicClient.socket.send(JSON.stringify({ type: "join", roomId: null, password: "" }));
    expect(await publicClient.next("registered")).toMatchObject({ turns: [] });
  });
});
