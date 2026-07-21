// @vitest-environment node

import { describe, expect, it } from "vite-plus/test";

import { createTurnIceServers } from "./turn.js";

describe("createTurnIceServers", () => {
  it("creates coturn REST credentials without exposing the shared secret", () => {
    const getIceServers = createTurnIceServers({
      sharedSecret: "test-shared-secret",
      now: () => 1_700_000_000_000,
    });

    expect(getIceServers("peer-1")).toEqual([
      {
        urls: [
          "turn:stun.sneezio.com:3478?transport=udp",
          "turn:stun.sneezio.com:3478?transport=tcp",
        ],
        username: "1700086400:peer-1",
        credential: "To+sYElre8UtGsY3GpiC//WVdYQ=",
      },
    ]);
  });
});
