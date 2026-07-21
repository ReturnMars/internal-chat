import { describe, expect, it } from "vite-plus/test";

import { useSignaling } from "./useSignaling";

class FakeSocket {
  readyState: number = WebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  open() {
    this.readyState = WebSocket.OPEN;
    this.onopen?.();
  }

  receive(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) } as MessageEvent<string>);
  }

  send(value: string) {
    this.sent.push(value);
  }

  close() {
    this.readyState = WebSocket.CLOSED;
    this.onclose?.();
  }
}

describe("useSignaling", () => {
  it("joins, tracks server state, and sends actions through one socket", () => {
    const socket = new FakeSocket();
    let url = "";
    const signaling = useSignaling({
      location: { protocol: "https:", host: "example.test" },
      baseUrl: "/fgdx/",
      socketFactory: (value) => {
        url = value;
        return socket as unknown as WebSocket;
      },
    });

    expect(signaling.iceServers.value).toEqual([]);

    signaling.connect("team", "secret");
    socket.open();
    socket.receive({
      type: "registered",
      id: "me",
      roomId: "team",
      turns: [{ urls: "stun:stun.sneezio.com:3478" }],
    });
    socket.receive({ type: "users", users: [{ id: "me", nickname: null }] });
    signaling.setNickname("Laptop");

    expect(url).toBe("wss://example.test/fgdx/ws");
    expect(socket.sent.map((value) => JSON.parse(value))).toEqual([
      { type: "join", roomId: "team", password: "secret" },
      { type: "nickname", nickname: "Laptop" },
    ]);
    expect(signaling.meId.value).toBe("me");
    expect(signaling.users.value).toEqual([{ id: "me", nickname: null }]);
    expect(signaling.iceServers.value).toEqual([{ urls: "stun:stun.sneezio.com:3478" }]);
    expect(signaling.status.value).toBe("connected");

    signaling.close();
  });

  it("keeps ICE servers empty when the room has none", () => {
    const socket = new FakeSocket();
    const signaling = useSignaling({
      location: { protocol: "https:", host: "example.test" },
      socketFactory: () => socket as unknown as WebSocket,
    });

    signaling.connect(null);
    socket.open();
    socket.receive({ type: "registered", id: "me", roomId: null, turns: [] });

    expect(signaling.iceServers.value).toEqual([]);
    signaling.close();
  });
});
