import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";

import { parseClientMessage } from "./protocol.js";
import { UserRegistry } from "./users.js";

const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function send(res, status, body = "") {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(body);
}

async function isFile(filePath) {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

function streamFile(req, res, filePath, cacheControl) {
  res.writeHead(200, {
    "Cache-Control": cacheControl,
    "Content-Type": CONTENT_TYPES[path.extname(filePath)] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") return res.end();
  const stream = createReadStream(filePath);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

function sendSocket(socket, message, callback) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message), callback);
}

function passwordMatches(expected, password) {
  const actual = createHash("md5").update(password).digest("hex").toLowerCase();
  const configured = String(expected).toLowerCase();
  return (
    actual.length === configured.length &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(configured))
  );
}

function getClientIp(request, trustProxy) {
  if (trustProxy) {
    const forwarded = request.headers["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim();
    const realIp = request.headers["x-real-ip"];
    if (typeof realIp === "string" && realIp.trim()) return realIp.trim();
  }
  return request.socket.remoteAddress ?? "unknown";
}

function publicUsers(roomUsers) {
  return roomUsers.map(({ id, nickname }) => ({ id, nickname }));
}

export function createAppServer({
  staticDir,
  rooms = [],
  trustProxy = false,
  getTurnIceServers = () => [],
}) {
  const root = path.resolve(staticDir);
  const indexPath = path.join(root, "index.html");
  const roomConfig = new Map(rooms.map((room) => [room.roomId, room]));
  const users = new UserRegistry();

  const server = createServer(async (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method Not Allowed");

    let pathname;
    try {
      pathname = decodeURIComponent((req.url ?? "/").split("?", 1)[0]);
    } catch {
      return send(res, 400, "Bad Request");
    }

    const requestedPath = path.resolve(root, pathname.replace(/^\/+/, ""));
    if (requestedPath !== root && !requestedPath.startsWith(`${root}${path.sep}`)) {
      return send(res, 404, "Not Found");
    }

    if (pathname !== "/" && (await isFile(requestedPath))) {
      const cache = pathname.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache";
      return streamFile(req, res, requestedPath, cache);
    }

    if (pathname === "/" || (!path.extname(pathname) && pathname !== "/ws")) {
      if (await isFile(indexPath)) return streamFile(req, res, indexPath, "no-cache");
    }

    return send(res, 404, "Not Found");
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on("upgrade", (request, socket, head) => {
    if ((request.url ?? "").split("?", 1)[0] !== "/ws") return socket.destroy();
    sockets.handleUpgrade(request, socket, head, (webSocket) =>
      sockets.emit("connection", webSocket, request),
    );
  });

  sockets.on("connection", (socket, request) => {
    let joined = false;
    let cleanedUp = false;
    const joinTimeout = setTimeout(() => socket.close(1008, "join required"), 5_000);

    const broadcastUsers = () => {
      const roomUsers = users.listForSocket(socket);
      const message = { type: "users", users: publicUsers(roomUsers) };
      roomUsers.forEach((user) => sendSocket(user.socket, message));
    };

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      clearTimeout(joinTimeout);
      const remaining = users.listForSocket(socket).filter((user) => user.socket !== socket);
      users.unregister(socket);
      const message = { type: "users", users: publicUsers(remaining) };
      remaining.forEach((user) => sendSocket(user.socket, message));
    };

    socket.on("message", (data, isBinary) => {
      if (isBinary) return;
      const message = parseClientMessage(data);
      if (!message) return;

      if (!joined) {
        if (message.type !== "join") return;
        const config = message.roomId ? roomConfig.get(message.roomId) : null;
        if (message.roomId && (!config || !passwordMatches(config.pwd, message.password))) {
          return sendSocket(socket, { type: "error", code: "room_auth_failed" }, () =>
            socket.close(1008, "room auth failed"),
          );
        }

        const user = users.register(getClientIp(request, trustProxy), message.roomId, socket);
        joined = true;
        clearTimeout(joinTimeout);
        sendSocket(socket, {
          type: "registered",
          id: user.id,
          roomId: message.roomId,
          turns: config ? [...config.turns, ...getTurnIceServers(user.id)] : [],
        });
        broadcastUsers();
        return;
      }

      if (message.type === "ping") return sendSocket(socket, { type: "pong" });

      if (message.type === "nickname") {
        users.updateNickname(socket, message.nickname);
        const current = users.findBySocket(socket);
        const roomUsers = users.listForSocket(socket);
        roomUsers.forEach((user) =>
          sendSocket(user.socket, {
            type: "nickname",
            id: current.id,
            nickname: message.nickname,
          }),
        );
        return broadcastUsers();
      }

      const sender = users.findBySocket(socket);
      const target = users.findTarget(socket, message.targetId);
      if (!sender || !target) return;
      if (message.type === "candidate") {
        return sendSocket(target.socket, {
          type: "candidate",
          from: sender.id,
          candidate: message.candidate,
        });
      }
      return sendSocket(target.socket, {
        type: message.type,
        from: sender.id,
        description: message.description,
      });
    });

    socket.on("close", cleanup);
    socket.on("error", cleanup);
  });

  return server;
}
