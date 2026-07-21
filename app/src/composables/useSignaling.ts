import { ref } from "vue";

import {
  parseServerMessage,
  type ClientMessage,
  type PublicUser,
  type ServerMessage,
} from "@/lib/protocol";

interface SignalingOptions {
  location?: Pick<Location, "host" | "protocol">;
  baseUrl?: string;
  socketFactory?: (url: string) => WebSocket;
}

type SignalMessage = Extract<ServerMessage, { type: "offer" | "answer" | "candidate" }>;

export function useSignaling(options: SignalingOptions = {}) {
  const location = options.location ?? window.location;
  const baseUrl = options.baseUrl ?? import.meta.env.BASE_URL;
  const socketFactory = options.socketFactory ?? ((url: string) => new WebSocket(url));
  const meId = ref("");
  const roomId = ref<string | null>(null);
  const users = ref<PublicUser[]>([]);
  const iceServers = ref<RTCIceServer[]>([{ urls: "stun:stun.l.google.com:19302" }]);
  const status = ref<"disconnected" | "connecting" | "authenticating" | "connected">(
    "disconnected",
  );
  const errorCode = ref<string | null>(null);
  const signalListeners = new Set<(message: SignalMessage) => void>();
  let socket: WebSocket | null = null;
  let keepalive: ReturnType<typeof setInterval> | null = null;

  function send(message: ClientMessage) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  function close() {
    if (keepalive) clearInterval(keepalive);
    keepalive = null;
    socket?.close();
    socket = null;
    status.value = "disconnected";
  }

  function connect(nextRoomId: string | null, password = "") {
    close();
    errorCode.value = null;
    status.value = "connecting";
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
    socket = socketFactory(`${protocol}//${location.host}${base}ws`);

    socket.onopen = () => {
      status.value = "authenticating";
      send({ type: "join", roomId: nextRoomId, password });
      keepalive = setInterval(() => send({ type: "ping" }), 20_000);
    };
    socket.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      const message = parseServerMessage(event.data);
      if (!message) return;

      if (message.type === "registered") {
        meId.value = message.id;
        roomId.value = message.roomId;
        iceServers.value = [{ urls: "stun:stun.l.google.com:19302" }, ...message.turns];
        status.value = "connected";
      } else if (message.type === "users") {
        users.value = message.users;
      } else if (message.type === "nickname") {
        users.value = users.value.map((user) =>
          user.id === message.id ? { ...user, nickname: message.nickname } : user,
        );
      } else if (message.type === "error") {
        errorCode.value = message.code;
      } else if (
        message.type === "offer" ||
        message.type === "answer" ||
        message.type === "candidate"
      ) {
        signalListeners.forEach((listener) => listener(message));
      }
    };
    socket.onerror = () => {
      errorCode.value ??= "connection_failed";
    };
    socket.onclose = () => {
      if (keepalive) clearInterval(keepalive);
      keepalive = null;
      status.value = "disconnected";
    };
  }

  function setNickname(nickname: string) {
    return send({ type: "nickname", nickname });
  }

  function sendDescription(targetId: string, description: RTCSessionDescriptionInit) {
    if (description.type !== "offer" && description.type !== "answer") return false;
    return send({ type: description.type, targetId, description });
  }

  function sendCandidate(targetId: string, candidate: RTCIceCandidateInit) {
    return send({ type: "candidate", targetId, candidate });
  }

  function onSignal(listener: (message: SignalMessage) => void) {
    signalListeners.add(listener);
    return () => signalListeners.delete(listener);
  }

  return {
    meId,
    roomId,
    users,
    iceServers,
    status,
    errorCode,
    connect,
    close,
    setNickname,
    sendDescription,
    sendCandidate,
    onSignal,
  };
}
