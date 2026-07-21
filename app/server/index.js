import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { createAppServer } from "./app.js";
import { loadRoomConfig } from "./config.js";
import { createTurnIceServers } from "./turn.js";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.argv[2] ?? process.env.PORT ?? 8081);
const configPath = process.env.ROOM_CONFIG ?? path.resolve(process.cwd(), "room_pwd.json");

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("端口必须是 1 到 65535 之间的整数");
}

const rooms = await loadRoomConfig(configPath);
const getTurnIceServers = createTurnIceServers({
  sharedSecret: process.env.TURN_SHARED_SECRET ?? "",
});
const server = createAppServer({
  staticDir: path.join(appRoot, "dist"),
  rooms,
  trustProxy: process.env.TRUST_PROXY === "1",
  getTurnIceServers,
});

server.listen(port, "0.0.0.0", () => {
  console.log(`发个东西已启动：http://localhost:${port}（已加载 ${rooms.length} 个房间）`);
});
