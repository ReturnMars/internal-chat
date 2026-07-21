import { computed, getCurrentScope, onScopeDispose, ref, watch, type Ref } from "vue";

import { PeerSession, shouldInitiate, type PeerCallbacks, type ReceivedFile } from "@/lib/peer";
import type { FileOffer } from "@/lib/fileTransfer";
import type { PublicUser, ServerMessage } from "@/lib/protocol";

type SignalMessage = Extract<ServerMessage, { type: "offer" | "answer" | "candidate" }>;

interface SignalingPeerApi {
  meId: Ref<string>;
  users: Ref<PublicUser[]>;
  iceServers: Ref<RTCIceServer[]>;
  sendDescription: (targetId: string, description: RTCSessionDescriptionInit) => boolean | void;
  sendCandidate: (targetId: string, candidate: RTCIceCandidateInit) => boolean | void;
  onSignal: (listener: (message: SignalMessage) => void) => () => void;
}

interface PeerLike {
  startOffer: () => Promise<void>;
  handleOffer: (description: RTCSessionDescriptionInit) => Promise<void>;
  handleAnswer: (description: RTCSessionDescriptionInit) => Promise<void>;
  addCandidate: (candidate: RTCIceCandidateInit) => Promise<void>;
  sendText: (text: string) => boolean;
  sendFile: (file: File, onProgress: (sent: number, total: number) => void) => Promise<void>;
  cancelFile: () => void;
  close: () => void;
}

interface PeerOptions {
  sessionFactory?: (id: string, iceServers: RTCIceServer[], callbacks: PeerCallbacks) => PeerLike;
}

export type ChatItem =
  | { id: string; kind: "text"; from: string; own: boolean; text: string; createdAt: number }
  | {
      id: string;
      kind: "file";
      from: string;
      own: boolean;
      name: string;
      size: number;
      mime: string;
      url?: string;
      createdAt: number;
    };

export interface IncomingOffer {
  peerId: string;
  offer: FileOffer;
  accept: () => void;
  reject: () => void;
}

export interface TransferProgress {
  peerId: string;
  name: string;
  sent: number;
  total: number;
}

export function usePeers(signaling: SignalingPeerApi, options: PeerOptions = {}) {
  const sessionFactory =
    options.sessionFactory ??
    ((id: string, iceServers: RTCIceServer[], callbacks: PeerCallbacks) =>
      new PeerSession(id, iceServers, callbacks));
  const sessions = new Map<string, PeerLike>();
  const peerStates = ref<Record<string, RTCPeerConnectionState | "disconnected">>({});
  const messages = ref<ChatItem[]>([]);
  const incomingOffer = ref<IncomingOffer | null>(null);
  const incomingProgress = ref<{ peerId: string; received: number; total: number } | null>(null);
  const transfer = ref<TransferProgress | null>(null);
  const transferError = ref<string | null>(null);
  let activeTransferPeer: PeerLike | null = null;

  const connectedIds = computed(() =>
    Object.entries(peerStates.value)
      .filter(([, state]) => state === "connected")
      .map(([id]) => id),
  );

  function addText(from: string, text: string, own = false) {
    messages.value.push({
      id: crypto.randomUUID(),
      kind: "text",
      from,
      own,
      text,
      createdAt: Date.now(),
    });
  }

  function addFile(from: string, file: ReceivedFile) {
    messages.value.push({
      id: crypto.randomUUID(),
      kind: "file",
      from,
      own: false,
      name: file.name,
      size: file.size,
      mime: file.mime,
      url: URL.createObjectURL(file.blob),
      createdAt: Date.now(),
    });
    incomingProgress.value = null;
  }

  function ensureSession(id: string) {
    const existing = sessions.get(id);
    if (existing) return existing;

    const callbacks: PeerCallbacks = {
      sendDescription: (description) => signaling.sendDescription(id, description),
      sendCandidate: (candidate) => signaling.sendCandidate(id, candidate),
      onState: (state) => {
        peerStates.value = { ...peerStates.value, [id]: state };
      },
      onText: (text) => addText(id, text),
      onFileOffer: (offer, decision) => {
        if (incomingOffer.value) return decision.reject();
        incomingOffer.value = { peerId: id, offer, ...decision };
      },
      onFileReceived: (file) => addFile(id, file),
      onReceiveProgress: (received, total) => {
        incomingProgress.value = { peerId: id, received, total };
      },
      onReceiveCancelled: () => {
        if (incomingOffer.value?.peerId === id) incomingOffer.value = null;
        if (incomingProgress.value?.peerId === id) incomingProgress.value = null;
      },
    };
    const session = sessionFactory(id, signaling.iceServers.value, callbacks);
    sessions.set(id, session);
    peerStates.value = { ...peerStates.value, [id]: "disconnected" };
    return session;
  }

  function syncPeers() {
    const meId = signaling.meId.value;
    const wanted = new Set(
      signaling.users.value.map((user) => user.id).filter((id) => id !== meId),
    );

    for (const [id, session] of sessions) {
      if (wanted.has(id)) continue;
      session.close();
      sessions.delete(id);
      const next = { ...peerStates.value };
      delete next[id];
      peerStates.value = next;
    }

    if (!meId) return;
    for (const id of wanted) {
      if (sessions.has(id)) continue;
      const session = ensureSession(id);
      if (shouldInitiate(meId, id)) {
        void session.startOffer().catch(() => {
          peerStates.value = { ...peerStates.value, [id]: "failed" };
        });
      }
    }
  }

  async function handleSignal(message: SignalMessage) {
    const session = ensureSession(message.from);
    if (message.type === "offer") await session.handleOffer(message.description);
    else if (message.type === "answer") await session.handleAnswer(message.description);
    else if (message.type === "candidate") await session.addCandidate(message.candidate);
  }

  const stopWatch = watch([signaling.meId, signaling.users, signaling.iceServers], syncPeers, {
    deep: true,
    immediate: true,
  });
  const stopSignals = signaling.onSignal((message) => {
    void handleSignal(message).catch(() => {
      peerStates.value = { ...peerStates.value, [message.from]: "failed" };
    });
  });

  function sendText(text: string) {
    if (!text || text.length > 64 * 1024) return 0;
    let sent = 0;
    for (const session of sessions.values()) if (session.sendText(text)) sent += 1;
    addText(signaling.meId.value, text, true);
    return sent;
  }

  async function sendFile(file: File, peerIds: string[]) {
    transferError.value = null;
    try {
      for (const peerId of peerIds) {
        const session = sessions.get(peerId);
        if (!session) throw new Error("接收方尚未连接");
        activeTransferPeer = session;
        transfer.value = { peerId, name: file.name, sent: 0, total: file.size };
        await session.sendFile(file, (sent, total) => {
          transfer.value = { peerId, name: file.name, sent, total };
        });
      }
      messages.value.push({
        id: crypto.randomUUID(),
        kind: "file",
        from: signaling.meId.value,
        own: true,
        name: file.name,
        size: file.size,
        mime: file.type,
        url: URL.createObjectURL(file),
        createdAt: Date.now(),
      });
    } catch (error) {
      transferError.value = error instanceof Error ? error.message : "文件发送失败";
      throw error;
    } finally {
      activeTransferPeer = null;
      transfer.value = null;
    }
  }

  function cancelTransfer() {
    activeTransferPeer?.cancelFile();
  }

  function acceptIncoming() {
    incomingOffer.value?.accept();
    incomingOffer.value = null;
  }

  function rejectIncoming() {
    incomingOffer.value?.reject();
    incomingOffer.value = null;
  }

  function close() {
    stopWatch();
    stopSignals();
    sessions.forEach((session) => session.close());
    sessions.clear();
    for (const message of messages.value) {
      if (message.kind === "file" && message.url) URL.revokeObjectURL(message.url);
    }
  }

  if (getCurrentScope()) onScopeDispose(close);

  return {
    peerStates,
    connectedIds,
    messages,
    incomingOffer,
    incomingProgress,
    transfer,
    transferError,
    sendText,
    sendFile,
    cancelTransfer,
    acceptIncoming,
    rejectIncoming,
    close,
  };
}
