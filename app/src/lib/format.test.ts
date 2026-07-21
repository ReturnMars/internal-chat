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
    expect(formatEta(1024, 1024)).toBe("约 1 秒");
    expect(formatEta(100, 0)).toBe("计算中…");
    expect(formatClock(Date.UTC(2026, 0, 1, 12, 34))).toMatch(/\d{2}:\d{2}/);
  });

  it("derives stable avatar tone and initials", () => {
    expect(avatarTone("abc")).toEqual(avatarTone("abc"));
    expect(initials("MacBook")).toBe("M");
    expect(initials("小明")).toBe("小");
    expect(initials("")).toBe("?");
  });
});
