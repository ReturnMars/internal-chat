import { randomUUID } from "node:crypto";

function normalizeIp(ip) {
  return ip.toLowerCase().replace(/^::ffff:/, "");
}

function isPrivateIp(value) {
  const ip = normalizeIp(value);
  if (ip === "::1" || ip.startsWith("10.") || ip.startsWith("127.") || ip.startsWith("192.168.")) {
    return true;
  }
  if (ip.startsWith("172.")) {
    const second = Number(ip.split(".")[1]);
    return second >= 16 && second <= 31;
  }
  return ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80:");
}

function roomKey(ip, roomId) {
  if (roomId) return `room:${roomId}`;
  const normalizedIp = normalizeIp(ip);
  return isPrivateIp(normalizedIp) ? "network:private" : `network:${normalizedIp}`;
}

export class UserRegistry {
  #bySocket = new WeakMap();
  #rooms = new Map();

  register(ip, roomId, socket) {
    const key = roomKey(ip, roomId);
    const user = { id: randomUUID(), ip, roomId, socket, nickname: null, key };
    const room = this.#rooms.get(key) ?? new Map();
    room.set(user.id, user);
    this.#rooms.set(key, room);
    this.#bySocket.set(socket, user);
    return user;
  }

  findBySocket(socket) {
    return this.#bySocket.get(socket);
  }

  listForSocket(socket) {
    const user = this.findBySocket(socket);
    return user ? Array.from(this.#rooms.get(user.key)?.values() ?? []) : [];
  }

  findTarget(socket, id) {
    const user = this.findBySocket(socket);
    return user ? this.#rooms.get(user.key)?.get(id) : undefined;
  }

  updateNickname(socket, nickname) {
    const user = this.findBySocket(socket);
    if (!user) return false;
    user.nickname = nickname;
    return true;
  }

  unregister(socket) {
    const user = this.findBySocket(socket);
    if (!user) return undefined;
    const room = this.#rooms.get(user.key);
    room?.delete(user.id);
    if (room?.size === 0) this.#rooms.delete(user.key);
    this.#bySocket.delete(socket);
    return user;
  }
}
