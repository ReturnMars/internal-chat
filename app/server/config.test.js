import { describe, expect, it } from "vite-plus/test";

import { parseRoomConfig } from "./config.js";

describe("parseRoomConfig", () => {
  it("keeps only valid room records and never exposes unrelated fields", () => {
    expect(
      parseRoomConfig([
        { roomId: "team", pwd: "0123456789abcdef0123456789abcdef", turns: [], remark: "private" },
        { roomId: "", pwd: "bad" },
      ]),
    ).toEqual([{ roomId: "team", pwd: "0123456789abcdef0123456789abcdef", turns: [] }]);
  });
});
