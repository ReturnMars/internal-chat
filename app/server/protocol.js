const MAX_MESSAGE_BYTES = 64 * 1024;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isShortString(value, max) {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

export function parseClientMessage(raw) {
  const text = typeof raw === "string" ? raw : raw?.toString?.("utf8");
  if (!text || Buffer.byteLength(text) > MAX_MESSAGE_BYTES) return null;

  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value) || typeof value.type !== "string") return null;

  if (value.type === "join") {
    const roomId = typeof value.roomId === "string" ? value.roomId.trim() : "";
    const password = typeof value.password === "string" ? value.password : "";
    if (roomId.length > 32 || password.length > 128) return null;
    return { type: "join", roomId: roomId || null, password };
  }

  if (value.type === "ping") return { type: "ping" };

  if (value.type === "nickname") {
    const nickname = typeof value.nickname === "string" ? value.nickname.trim() : "";
    if (!nickname || [...nickname].length > 20) return null;
    return { type: "nickname", nickname };
  }

  if (!isShortString(value.targetId, 64)) return null;

  if (value.type === "candidate") {
    if (!isObject(value.candidate) || !isShortString(value.candidate.candidate, 8_192)) return null;
    return { type: "candidate", targetId: value.targetId, candidate: value.candidate };
  }

  if (value.type === "offer" || value.type === "answer") {
    const description = value.description;
    if (
      !isObject(description) ||
      description.type !== value.type ||
      !isShortString(description.sdp, 60_000)
    ) {
      return null;
    }
    return {
      type: value.type,
      targetId: value.targetId,
      description: { type: description.type, sdp: description.sdp },
    };
  }

  return null;
}
