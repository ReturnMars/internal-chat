import { nextTick, ref } from "vue";
import { describe, expect, it, vi } from "vite-plus/test";

import type { PeerCallbacks } from "@/lib/peer";
import { usePeers } from "./usePeers";

class FakePeer {
  callbacks: PeerCallbacks;
  startOffer = vi.fn(async () => undefined);
  close = vi.fn();
  sendText = vi.fn(() => true);
  sendFile = vi.fn(
    (_file: File, _onProgress: (sent: number, total: number) => void): Promise<void> =>
      Promise.resolve(),
  );
  cancelFile = vi.fn();
  cancelReceive = vi.fn();
  handleOffer = vi.fn(async () => undefined);
  handleAnswer = vi.fn(async () => undefined);
  addCandidate = vi.fn(async () => undefined);

  constructor(callbacks: PeerCallbacks) {
    this.callbacks = callbacks;
  }
}

describe("usePeers", () => {
  it("creates one deterministic offerer, records messages, and removes departed peers", async () => {
    const sessions: FakePeer[] = [];
    let signalListener: ((message: never) => void) | undefined;
    const signaling = {
      meId: ref("a"),
      users: ref([
        { id: "a", nickname: "Me" },
        { id: "b", nickname: "Phone" },
      ]),
      iceServers: ref<RTCIceServer[]>([]),
      sendDescription: vi.fn(),
      sendCandidate: vi.fn(),
      onSignal: vi.fn((listener) => {
        signalListener = listener;
        return () => undefined;
      }),
    };
    const peers = usePeers(signaling, {
      sessionFactory: (_id, _iceServers, callbacks) => {
        const peer = new FakePeer(callbacks);
        sessions.push(peer);
        return peer;
      },
    });

    await nextTick();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.startOffer).toHaveBeenCalledOnce();

    sessions[0]?.callbacks.onText("hello");
    expect(peers.messages.value[0]).toMatchObject({ from: "b", text: "hello", own: false });

    signaling.users.value = [{ id: "a", nickname: "Me" }];
    await nextTick();
    expect(sessions[0]?.close).toHaveBeenCalledOnce();

    expect(signalListener).toBeTypeOf("function");
    peers.close();
  });

  it("notifies every selected recipient immediately", async () => {
    const sessions = new Map<string, FakePeer>();
    const controls = new Map<string, { finish: () => void }>();
    const signaling = {
      meId: ref("me"),
      users: ref([
        { id: "me", nickname: "Me" },
        { id: "a", nickname: "Phone" },
        { id: "b", nickname: "Laptop" },
      ]),
      iceServers: ref<RTCIceServer[]>([]),
      sendDescription: vi.fn(),
      sendCandidate: vi.fn(),
      onSignal: vi.fn(() => () => undefined),
    };
    const peers = usePeers(signaling, {
      sessionFactory: (id, _iceServers, callbacks) => {
        const peer = new FakePeer(callbacks);
        peer.sendFile.mockImplementation(
          () =>
            new Promise<void>((resolve) => {
              controls.set(id, { finish: resolve });
            }),
        );
        sessions.set(id, peer);
        return peer;
      },
    });
    await nextTick();

    const sending = peers.sendFile(new File(["data"], "file.txt"), ["a", "b"]);
    expect(sessions.get("a")?.sendFile).toHaveBeenCalledOnce();
    expect(sessions.get("b")?.sendFile).toHaveBeenCalledOnce();
    controls.get("a")?.finish();
    controls.get("b")?.finish();
    await sending;
    peers.close();
  });
});
