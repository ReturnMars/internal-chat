import { describe, expect, it } from "vite-plus/test";

import { parseServerMessage } from "./protocol";

describe("parseServerMessage", () => {
  it("accepts registration, users, and signaling messages", () => {
    expect(
      parseServerMessage(
        '{"type":"registered","id":"me","roomId":null,"turns":[{"urls":"stun:test"}]}',
      ),
    ).toEqual({ type: "registered", id: "me", roomId: null, turns: [{ urls: "stun:test" }] });
    expect(parseServerMessage('{"type":"users","users":[{"id":"me","nickname":null}]}')).toEqual({
      type: "users",
      users: [{ id: "me", nickname: null }],
    });
    expect(
      parseServerMessage(
        '{"type":"answer","from":"peer","description":{"type":"answer","sdp":"v=0"}}',
      ),
    ).toEqual({
      type: "answer",
      from: "peer",
      description: { type: "answer", sdp: "v=0" },
    });
  });

  it("rejects malformed or incomplete server data", () => {
    expect(parseServerMessage("not json")).toBeNull();
    expect(parseServerMessage("null")).toBeNull();
    expect(parseServerMessage('{"type":"registered"}')).toBeNull();
    expect(parseServerMessage('{"type":"users","users":[{"id":1}]}')).toBeNull();
    expect(parseServerMessage('{"type":"offer","from":"peer"}')).toBeNull();
  });
});
