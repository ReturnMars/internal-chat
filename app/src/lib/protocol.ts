export interface PublicUser {
  id: string;
  nickname: string | null;
}

export type ClientMessage =
  | { type: "join"; roomId: string | null; password: string }
  | { type: "ping" }
  | { type: "nickname"; nickname: string }
  | { type: "candidate"; targetId: string; candidate: RTCIceCandidateInit }
  | { type: "offer" | "answer"; targetId: string; description: RTCSessionDescriptionInit };

export type ServerMessage =
  | { type: "registered"; id: string; roomId: string | null; turns: RTCIceServer[] }
  | { type: "users"; users: PublicUser[] }
  | { type: "nickname"; id: string; nickname: string }
  | { type: "candidate"; from: string; candidate: RTCIceCandidateInit }
  | { type: "offer" | "answer"; from: string; description: RTCSessionDescriptionInit }
  | { type: "error"; code: string }
  | { type: "pong" };

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

function parseIceServers(value: unknown): RTCIceServer[] | null {
  if (!Array.isArray(value)) return null;
  const servers: RTCIceServer[] = [];
  for (const item of value) {
    if (!isObject(item)) return null;
    const urls = item.urls;
    if (
      !(
        typeof urls === "string" ||
        (Array.isArray(urls) && urls.every((url) => typeof url === "string"))
      )
    ) {
      return null;
    }
    if (item.username !== undefined && typeof item.username !== "string") return null;
    if (item.credential !== undefined && typeof item.credential !== "string") return null;
    servers.push({
      urls,
      ...(typeof item.username === "string" ? { username: item.username } : {}),
      ...(typeof item.credential === "string" ? { credential: item.credential } : {}),
    });
  }
  return servers;
}

export function parseServerMessage(raw: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(value) || typeof value.type !== "string") return null;

  if (value.type === "registered") {
    const turns = parseIceServers(value.turns);
    const roomId = value.roomId;
    if (!isId(value.id) || !(roomId === null || typeof roomId === "string") || !turns) return null;
    return { type: "registered", id: value.id, roomId, turns };
  }

  if (value.type === "users") {
    if (!Array.isArray(value.users)) return null;
    const users: PublicUser[] = [];
    for (const item of value.users) {
      if (
        !isObject(item) ||
        !isId(item.id) ||
        !(item.nickname === null || typeof item.nickname === "string")
      ) {
        return null;
      }
      users.push({ id: item.id, nickname: item.nickname });
    }
    return { type: "users", users };
  }

  if (value.type === "nickname") {
    if (!isId(value.id) || typeof value.nickname !== "string") return null;
    return { type: "nickname", id: value.id, nickname: value.nickname };
  }

  if (value.type === "candidate") {
    if (
      !isId(value.from) ||
      !isObject(value.candidate) ||
      typeof value.candidate.candidate !== "string"
    ) {
      return null;
    }
    return {
      type: "candidate",
      from: value.from,
      candidate: value.candidate as RTCIceCandidateInit,
    };
  }

  if (value.type === "offer" || value.type === "answer") {
    if (
      !isId(value.from) ||
      !isObject(value.description) ||
      value.description.type !== value.type ||
      typeof value.description.sdp !== "string"
    ) {
      return null;
    }
    return {
      type: value.type,
      from: value.from,
      description: { type: value.type, sdp: value.description.sdp },
    };
  }

  if (value.type === "error" && typeof value.code === "string") {
    return { type: "error", code: value.code };
  }
  if (value.type === "pong") return { type: "pong" };
  return null;
}
