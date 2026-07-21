import { describe, expect, it } from "vite-plus/test";

import { FileReceiver, validateFileOffer } from "./fileTransfer";

describe("FileReceiver", () => {
  it("assembles an accepted file only when the declared size matches", async () => {
    const offer = validateFileOffer(
      { transferId: "transfer", name: "hello.txt", size: 5, mime: "text/plain" },
      10,
    );
    expect(offer).not.toBeNull();

    const receiver = new FileReceiver(offer!);
    expect(receiver.add(new TextEncoder().encode("he").buffer)).toBe(2);
    expect(receiver.add(new TextEncoder().encode("llo").buffer)).toBe(5);

    const file = receiver.finish();
    expect(file.type).toBe("text/plain");
    expect(await file.text()).toBe("hello");
  });

  it("rejects unsafe metadata, overflow, and incomplete files", () => {
    expect(validateFileOffer({ transferId: "x", name: "", size: 1 }, 10)).toBeNull();
    expect(validateFileOffer({ transferId: "x", name: "a", size: 11 }, 10)).toBeNull();

    const receiver = new FileReceiver({ transferId: "x", name: "a", size: 2, mime: "" });
    expect(() => receiver.add(new Uint8Array([1, 2, 3]).buffer)).toThrow("exceeds declared size");
    expect(() =>
      new FileReceiver({ transferId: "x", name: "a", size: 2, mime: "" }).finish(),
    ).toThrow("incomplete");
  });
});
