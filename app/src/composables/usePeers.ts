import { computed, getCurrentScope, onScopeDispose, ref, watch, type Ref } from "vue";

import { PeerSession, shouldInitiate, type PeerCallbacks, type ReceivedFile } from "@/lib/peer";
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
  cancelReceive: () => void;
  close: () => void;
}

interface PeerOptions {
  sessionFactory?: (id: string, iceServers: RTCIceServer[], callbacks: PeerCallbacks) => PeerLike;
}

/** Lifecycle of a file shown as a transcript message. */
export type FileTransferStatus =
  | "waiting" // outgoing: waiting for peer accept
  | "pending" // incoming: needs accept / reject
  | "transferring"
  | "done"
  | "rejected"
  | "cancelled"
  | "failed";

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
      status: FileTransferStatus;
      /** Bytes transferred so far */
      transferred: number;
      /** Instantaneous transfer rate (bytes/sec), while transferring */
      speedBps?: number;
      /** Peer this transfer is with (useful for multi-recipient send) */
      peerId: string;
      transferId?: string;
    };

interface FileDecision {
  accept: () => void;
  reject: () => void;
}

export function usePeers(signaling: SignalingPeerApi, options: PeerOptions = {}) {
  const sessionFactory =
    options.sessionFactory ??
    ((id: string, iceServers: RTCIceServer[], callbacks: PeerCallbacks) =>
      new PeerSession(id, iceServers, callbacks));
  const sessions = new Map<string, PeerLike>();
  const peerStates = ref<Record<string, RTCPeerConnectionState | "disconnected">>({});
  const messages = ref<ChatItem[]>([]);
  const transferError = ref<string | null>(null);
  const decisions = new Map<string, FileDecision>();
  /** Progress samples for speed estimation: messageId → last sample */
  const speedSamples = new Map<string, { at: number; bytes: number; speedBps: number }>();
  let activeTransferPeer: PeerLike | null = null;
  let activeOutgoingMessageId: string | null = null;

  function sampleSpeed(messageId: string, bytes: number): number {
    const now = Date.now();
    const prev = speedSamples.get(messageId);
    if (!prev || bytes < prev.bytes) {
      speedSamples.set(messageId, { at: now, bytes, speedBps: 0 });
      return 0;
    }
    const dt = (now - prev.at) / 1000;
    if (dt < 0.2) return prev.speedBps;
    const speedBps = (bytes - prev.bytes) / dt;
    speedSamples.set(messageId, { at: now, bytes, speedBps });
    return speedBps;
  }

  function clearSpeed(messageId: string) {
    speedSamples.delete(messageId);
  }

  const connectedIds = computed(() =>
    Object.entries(peerStates.value)
      .filter(([, state]) => state === "connected")
      .map(([id]) => id),
  );

  /** True while any file is waiting accept or actively transferring. */
  const fileBusy = computed(() =>
    messages.value.some(
      (item) =>
        item.kind === "file" &&
        (item.status === "waiting" || item.status === "pending" || item.status === "transferring"),
    ),
  );

  function patchFile(id: string, patch: Partial<Extract<ChatItem, { kind: "file" }>>) {
    const index = messages.value.findIndex((item) => item.id === id && item.kind === "file");
    if (index < 0) return;
    const current = messages.value[index];
    if (current?.kind !== "file") return;
    messages.value[index] = { ...current, ...patch };
  }

  function findIncomingFileMessage(peerId: string, transferId?: string) {
    return messages.value.find(
      (item) =>
        item.kind === "file" &&
        !item.own &&
        item.from === peerId &&
        (transferId ? item.transferId === transferId : true) &&
        (item.status === "pending" || item.status === "transferring"),
    );
  }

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
        // Protocol allows one pending offer at a time.
        const hasPending = messages.value.some(
          (item) => item.kind === "file" && item.status === "pending",
        );
        if (hasPending || decisions.size > 0) return decision.reject();

        const messageId = crypto.randomUUID();
        decisions.set(messageId, decision);
        messages.value.push({
          id: messageId,
          kind: "file",
          from: id,
          own: false,
          name: offer.name,
          size: offer.size,
          mime: offer.mime,
          createdAt: Date.now(),
          status: "pending",
          transferred: 0,
          peerId: id,
          transferId: offer.transferId,
        });
      },
      onFileReceived: (file: ReceivedFile) => {
        const existing = findIncomingFileMessage(id, file.transferId);
        const url = URL.createObjectURL(file.blob);
        if (existing && existing.kind === "file") {
          decisions.delete(existing.id);
          clearSpeed(existing.id);
          patchFile(existing.id, {
            status: "done",
            transferred: file.size,
            speedBps: 0,
            url,
            name: file.name,
            size: file.size,
            mime: file.mime,
          });
          return;
        }
        messages.value.push({
          id: crypto.randomUUID(),
          kind: "file",
          from: id,
          own: false,
          name: file.name,
          size: file.size,
          mime: file.mime,
          url,
          createdAt: Date.now(),
          status: "done",
          transferred: file.size,
          peerId: id,
          transferId: file.transferId,
        });
      },
      onReceiveProgress: (received, total) => {
        const existing = findIncomingFileMessage(id);
        if (existing && existing.kind === "file") {
          const speedBps = sampleSpeed(existing.id, received);
          patchFile(existing.id, {
            status: "transferring",
            transferred: received,
            size: total || existing.size,
            speedBps,
          });
        }
      },
      onReceiveCancelled: () => {
        const existing = findIncomingFileMessage(id);
        if (existing && existing.kind === "file") {
          decisions.delete(existing.id);
          clearSpeed(existing.id);
          if (existing.status === "pending" || existing.status === "transferring") {
            patchFile(existing.id, { status: "cancelled", speedBps: 0 });
          }
        }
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
    const previewUrl = URL.createObjectURL(file);

    try {
      for (const peerId of peerIds) {
        const session = sessions.get(peerId);
        if (!session) throw new Error("接收方尚未连接");

        const messageId = crypto.randomUUID();
        activeOutgoingMessageId = messageId;
        activeTransferPeer = session;

        messages.value.push({
          id: messageId,
          kind: "file",
          from: signaling.meId.value,
          own: true,
          name: file.name,
          size: file.size,
          mime: file.type,
          url: previewUrl,
          createdAt: Date.now(),
          status: "waiting",
          transferred: 0,
          peerId,
        });

        try {
          await session.sendFile(file, (sent, total) => {
            const speedBps = sampleSpeed(messageId, sent);
            patchFile(messageId, {
              status: "transferring",
              transferred: sent,
              size: total,
              speedBps,
            });
          });
          clearSpeed(messageId);
          patchFile(messageId, {
            status: "done",
            transferred: file.size,
            speedBps: 0,
          });
        } catch (error) {
          clearSpeed(messageId);
          const message = error instanceof Error ? error.message : "文件发送失败";
          if (/reject/i.test(message)) patchFile(messageId, { status: "rejected", speedBps: 0 });
          else if (/cancel/i.test(message))
            patchFile(messageId, { status: "cancelled", speedBps: 0 });
          else {
            patchFile(messageId, { status: "failed", speedBps: 0 });
            transferError.value = message;
            throw error;
          }
        } finally {
          if (activeOutgoingMessageId === messageId) {
            activeOutgoingMessageId = null;
            activeTransferPeer = null;
          }
        }
      }
    } catch (error) {
      if (!transferError.value) {
        transferError.value = error instanceof Error ? error.message : "文件发送失败";
      }
      throw error;
    }
  }

  function cancelTransfer(messageId?: string) {
    const id = messageId ?? activeOutgoingMessageId;
    if (!id) {
      activeTransferPeer?.cancelFile();
      return;
    }
    const item = messages.value.find((candidate) => candidate.id === id);
    if (!item || item.kind !== "file") return;

    clearSpeed(id);
    patchFile(id, { status: "cancelled", speedBps: 0 });

    if (item.own) {
      if (activeOutgoingMessageId === id || !messageId) activeTransferPeer?.cancelFile();
      else sessions.get(item.peerId)?.cancelFile();
      return;
    }

    // Incoming: abort receive and tell sender
    decisions.delete(id);
    sessions.get(item.peerId || item.from)?.cancelReceive();
  }

  function acceptIncoming(messageId: string) {
    const decision = decisions.get(messageId);
    if (!decision) return;
    decision.accept();
    decisions.delete(messageId);
    patchFile(messageId, { status: "transferring", transferred: 0 });
  }

  function rejectIncoming(messageId: string) {
    const decision = decisions.get(messageId);
    if (!decision) return;
    decision.reject();
    decisions.delete(messageId);
    patchFile(messageId, { status: "rejected" });
  }

  function close() {
    stopWatch();
    stopSignals();
    sessions.forEach((session) => session.close());
    sessions.clear();
    decisions.clear();
    for (const message of messages.value) {
      if (message.kind === "file" && message.url) URL.revokeObjectURL(message.url);
    }
  }

  if (getCurrentScope()) onScopeDispose(close);

  return {
    peerStates,
    connectedIds,
    messages,
    transferError,
    fileBusy,
    sendText,
    sendFile,
    cancelTransfer,
    acceptIncoming,
    rejectIncoming,
    close,
  };
}
