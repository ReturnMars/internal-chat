// @vitest-environment node

import { describe, expect, it } from "vite-plus/test";

import { UserRegistry } from "./users.js";

describe("UserRegistry", () => {
  it("binds each connection to a unique server-generated id", () => {
    const users = new UserRegistry();
    const sockets = Array.from({ length: 1_000 }, () => ({}));
    const ids = sockets.map((socket) => users.register("127.0.0.1", null, socket).id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(users.findBySocket(sockets[0])?.id).toBe(ids[0]);
  });

  it("groups private addresses together and isolates public addresses", () => {
    const users = new UserRegistry();
    const privateA = {};
    const privateB = {};
    const publicA = {};
    const publicB = {};

    users.register("192.168.1.10", null, privateA);
    users.register("::ffff:10.0.0.8", null, privateB);
    users.register("203.0.113.10", null, publicA);
    users.register("203.0.113.11", null, publicB);

    expect(users.listForSocket(privateA)).toHaveLength(2);
    expect(users.listForSocket(publicA)).toHaveLength(1);
    expect(users.listForSocket(publicB)).toHaveLength(1);
  });

  it("uses named rooms across addresses and only finds targets in the same room", () => {
    const users = new UserRegistry();
    const roomA = {};
    const roomB = {};
    const outsider = {};
    const target = users.register("203.0.113.10", "team", roomA);

    users.register("198.51.100.20", "team", roomB);
    users.register("198.51.100.20", null, outsider);

    expect(users.listForSocket(roomA)).toHaveLength(2);
    expect(users.findTarget(roomB, target.id)).toBe(target);
    expect(users.findTarget(outsider, target.id)).toBeUndefined();
  });

  it("updates and removes only the user bound to the socket", () => {
    const users = new UserRegistry();
    const socket = {};

    users.register("127.0.0.1", null, socket);

    expect(users.updateNickname(socket, "Laptop")).toBe(true);
    expect(users.findBySocket(socket)?.nickname).toBe("Laptop");
    expect(users.unregister(socket)?.nickname).toBe("Laptop");
    expect(users.unregister(socket)).toBeUndefined();
  });
});
