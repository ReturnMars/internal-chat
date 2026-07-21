import { readFile } from "node:fs/promises";

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validUrls(value) {
  return (
    typeof value === "string" ||
    (Array.isArray(value) && value.every((url) => typeof url === "string"))
  );
}

function parseTurns(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const turns = [];
  for (const item of value) {
    if (!isObject(item) || !validUrls(item.urls)) return null;
    if (item.username !== undefined && typeof item.username !== "string") return null;
    if (item.credential !== undefined && typeof item.credential !== "string") return null;
    turns.push({
      urls: item.urls,
      ...(typeof item.username === "string" ? { username: item.username } : {}),
      ...(typeof item.credential === "string" ? { credential: item.credential } : {}),
    });
  }
  return turns;
}

export function parseRoomConfig(value) {
  if (!Array.isArray(value)) return [];
  const rooms = [];
  for (const item of value) {
    if (!isObject(item)) continue;
    const roomId = typeof item.roomId === "string" ? item.roomId.trim() : "";
    const pwd = typeof item.pwd === "string" ? item.pwd.toLowerCase() : "";
    const turns = parseTurns(item.turns);
    if (!roomId || roomId.length > 32 || !/^[a-f\d]{32}$/.test(pwd) || !turns) continue;
    rooms.push({ roomId, pwd, turns });
  }
  return rooms;
}

export async function loadRoomConfig(filePath) {
  try {
    return parseRoomConfig(JSON.parse(await readFile(filePath, "utf8")));
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}
