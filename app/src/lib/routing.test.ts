import { describe, expect, it } from "vite-plus/test";

import { roomIdFromPath } from "./routing";

describe("roomIdFromPath", () => {
  it("does not treat the deployment base path as a room", () => {
    expect(roomIdFromPath("/fgdx/", "/fgdx/")).toBeNull();
    expect(roomIdFromPath("/fgdx/team", "/fgdx/")).toBe("team");
  });
});
