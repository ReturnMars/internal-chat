import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { PeerSession, shouldInitiate, type PeerCallbacks } from "./peer";

class FakeDataChannel extends EventTarget {
  readyState = "open";
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  binaryType = "arraybuffer";
  onmessage: ((event: { data: unknown }) => void) | null = null;
  sent: unknown[] = [];

  send(value: unknown) {
    this.sent.push(value);
  }

  close() {
    this.readyState = "closed";
  }
}

class FakeConnection {
  static latest: FakeConnection | null = null;
  localDescription: RTCSessionDescriptionInit | null = null;
  connectionState = "new";
  onicecandidate = null;
  onconnectionstatechange = null;
  ondatachannel = null;
  channel = new FakeDataChannel();

  constructor() {
    FakeConnection.latest = this;
  }

  createDataChannel() {
    return this.channel;
  }

  async createOffer() {
    return { type: "offer" as const, sdp: "offer" };
  }

  async setLocalDescription(description: RTCSessionDescriptionInit) {
    this.localDescription = description;
  }

  close() {}
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("shouldInitiate", () => {
  it("chooses exactly one offerer for every peer pair", () => {
    expect(shouldInitiate("a", "b")).toBe(true);
    expect(shouldInitiate("b", "a")).toBe(false);
    expect(shouldInitiate("a", "a")).toBe(false);
  });

  it("cancels immediately while waiting for the receiver", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("RTCPeerConnection", FakeConnection);
    const callbacks: PeerCallbacks = {
      sendDescription: vi.fn(),
      sendCandidate: vi.fn(),
      onState: vi.fn(),
      onText: vi.fn(),
      onFileOffer: vi.fn(),
      onFileReceived: vi.fn(),
      onReceiveProgress: vi.fn(),
      onReceiveCancelled: vi.fn(),
    };
    const session = new PeerSession("peer", [], callbacks);
    await session.startOffer();

    const sending = session.sendFile(new File(["data"], "file.txt"), vi.fn());
    const rejection = expect(sending).rejects.toThrow("cancelled");
    session.cancelFile();
    await vi.advanceTimersByTimeAsync(30_000);

    await rejection;
  });

  it("clears receive state when the sender cancels", async () => {
    vi.stubGlobal("RTCPeerConnection", FakeConnection);
    const callbacks: PeerCallbacks = {
      sendDescription: vi.fn(),
      sendCandidate: vi.fn(),
      onState: vi.fn(),
      onText: vi.fn(),
      onFileOffer: vi.fn((_offer, decision) => decision.accept()),
      onFileReceived: vi.fn(),
      onReceiveProgress: vi.fn(),
      onReceiveCancelled: vi.fn(),
    };
    const session = new PeerSession("peer", [], callbacks);
    await session.startOffer();
    const channel = FakeConnection.latest!.channel;

    channel.onmessage?.({
      data: JSON.stringify({
        kind: "file-start",
        transferId: "transfer",
        name: "file.txt",
        size: 4,
        mime: "text/plain",
      }),
    });
    channel.onmessage?.({ data: JSON.stringify({ kind: "file-cancel", transferId: "transfer" }) });

    expect(callbacks.onReceiveCancelled).toHaveBeenCalledOnce();
  });
});
