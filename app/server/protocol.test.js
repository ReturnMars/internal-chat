// @vitest-environment node

import { describe, expect, it } from "vite-plus/test";

import { parseClientMessage } from "./protocol.js";

describe("parseClientMessage", () => {
  it("accepts the supported messages and normalizes user text", () => {
    expect(parseClientMessage('{"type":"join","roomId":"team","password":"secret"}')).toEqual({
      type: "join",
      roomId: "team",
      password: "secret",
    });
    expect(parseClientMessage('{"type":"nickname","nickname":"  Laptop  "}')).toEqual({
      type: "nickname",
      nickname: "Laptop",
    });
    expect(
      parseClientMessage(
        '{"type":"offer","targetId":"peer-id","description":{"type":"offer","sdp":"v=0"}}',
      ),
    ).toEqual({
      type: "offer",
      targetId: "peer-id",
      description: { type: "offer", sdp: "v=0" },
    });
    expect(parseClientMessage('{"type":"ping"}')).toEqual({ type: "ping" });
  });

  it("rejects malformed, oversized, unknown, or incomplete messages", () => {
    expect(parseClientMessage("not json")).toBeNull();
    expect(parseClientMessage("null")).toBeNull();
    expect(parseClientMessage('{"type":"unknown"}')).toBeNull();
    expect(parseClientMessage('{"type":"nickname","nickname":"   "}')).toBeNull();
    expect(parseClientMessage('{"type":"offer","targetId":"peer-id"}')).toBeNull();
    expect(parseClientMessage("x".repeat(64 * 1024 + 1))).toBeNull();
  });
});
