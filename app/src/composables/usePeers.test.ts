import { nextTick, ref } from "vue";
import { describe, expect, it, vi } from "vite-plus/test";

import type { PeerCallbacks } from "@/lib/peer";
import { usePeers } from "./usePeers";

class FakePeer {
  callbacks: PeerCallbacks;
  startOffer = vi.fn(async () => undefined);
  close = vi.fn();
  sendText = vi.fn(() => true);
  sendFile = vi.fn(async () => undefined);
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
});
