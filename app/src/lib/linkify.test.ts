import { describe, expect, it } from "vite-plus/test";

import { linkify } from "./linkify";

describe("linkify", () => {
  it("only turns http and https URLs into safe link tokens", () => {
    expect(linkify("看 https://example.com/a?q=1 和 javascript:alert(1)")).toEqual([
      { kind: "text", value: "看 " },
      { kind: "link", value: "https://example.com/a?q=1" },
      { kind: "text", value: " 和 javascript:alert(1)" },
    ]);
  });
});
