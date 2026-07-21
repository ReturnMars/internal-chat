import { describe, expect, it } from "vite-plus/test";

import { avatarTone, formatBytes, formatClock, formatEta, formatSpeed, initials } from "./format";

describe("format", () => {
  it("formats bytes and speed", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatSpeed(1024 * 1024)).toBe("1.0 MB/s");
    expect(formatSpeed(0)).toBe("—");
  });

  it("formats eta and clock", () => {
    expect(formatEta(1024, 1024)).toBe("1s");
    expect(formatEta(100, 0)).toBe("—");
    expect(formatClock(Date.UTC(2026, 0, 1, 12, 34))).toMatch(/\d{2}:\d{2}/);
  });

  it("uses neutral avatar tone and initials", () => {
    expect(avatarTone("abc")).toEqual(avatarTone("xyz"));
    expect(avatarTone("abc").bg).toBe("#e8e8ed");
    expect(initials("MacBook")).toBe("M");
    expect(initials("小明")).toBe("小");
    expect(initials("")).toBe("?");
  });
});
