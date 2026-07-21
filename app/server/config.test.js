import { describe, expect, it } from "vite-plus/test";

import { parseRoomConfig } from "./config.js";

describe("parseRoomConfig", () => {
  it("keeps only valid room records and never exposes unrelated fields", () => {
    expect(
      parseRoomConfig([
        {
          roomId: "team",
          pwd: "0123456789abcdef0123456789abcdef",
          turns: [{ urls: "stun:stun.sneezio.com:3478" }],
          remark: "private",
        },
        {
          roomId: "broken",
          pwd: "0123456789abcdef0123456789abcdef",
          turns: [{ urls: 3478 }],
        },
        { roomId: "", pwd: "bad" },
      ]),
    ).toEqual([
      {
        roomId: "team",
        pwd: "0123456789abcdef0123456789abcdef",
        turns: [{ urls: "stun:stun.sneezio.com:3478" }],
      },
    ]);
  });
});
