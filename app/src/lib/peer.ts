import { FileReceiver, validateFileOffer, type FileOffer } from "./fileTransfer";

const CHUNK_BYTES = 64 * 1024;
const MAX_BUFFERED_BYTES = 1024 * 1024;
const DEFAULT_MAX_RECEIVE_BYTES = 512 * 1024 * 1024;

export interface ReceivedFile extends FileOffer {
  blob: Blob;
}

interface FileDecision {
  accept: () => void;
  reject: () => void;
}

export interface PeerCallbacks {
  sendDescription: (description: RTCSessionDescriptionInit) => void;
  sendCandidate: (candidate: RTCIceCandidateInit) => void;
  onState: (state: RTCPeerConnectionState | "disconnected") => void;
  onText: (text: string) => void;
  onFileOffer: (offer: FileOffer, decision: FileDecision) => void;
  onFileReceived: (file: ReceivedFile) => void;
  onReceiveProgress: (received: number, total: number) => void;
  onReceiveCancelled: () => void;
}

type FileControl =
  | ({ kind: "file-start" } & FileOffer)
  | {
      kind: "file-ready" | "file-reject" | "file-end" | "file-complete" | "file-cancel";
      transferId: string;
    };

export function shouldInitiate(myId: string, peerId: string) {
  return myId !== peerId && myId.localeCompare(peerId) < 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseControl(raw: string): { kind: "text"; text: string } | FileControl | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(value) || typeof value.kind !== "string") return null;
  if (value.kind === "text") {
    return typeof value.text === "string" && value.text.length <= 64 * 1024
      ? { kind: "text", text: value.text }
      : null;
  }
  if (value.kind === "file-start")
    return { kind: "file-start", ...(value as unknown as FileOffer) };
  if (
    ["file-ready", "file-reject", "file-end", "file-complete", "file-cancel"].includes(
      value.kind,
    ) &&
    typeof value.transferId === "string"
  ) {
    return { kind: value.kind, transferId: value.transferId } as FileControl;
  }
  return null;
}

export class PeerSession {
  readonly id: string;
  #callbacks: PeerCallbacks;
  #iceServers: RTCIceServer[];
  #maxReceiveBytes: number;
  #connection: RTCPeerConnection | null = null;
  #channel: RTCDataChannel | null = null;
  #pendingCandidates: RTCIceCandidateInit[] = [];
  #pendingOffer: FileOffer | null = null;
  #incoming: FileReceiver | null = null;
  #outgoing: { transferId: string; cancelled: boolean } | null = null;
  #waiters = new Map<
    string,
    { resolve: () => void; reject: (error: Error) => void; timeout: ReturnType<typeof setTimeout> }
  >();

  constructor(
    id: string,
    iceServers: RTCIceServer[],
    callbacks: PeerCallbacks,
    maxReceiveBytes = DEFAULT_MAX_RECEIVE_BYTES,
  ) {
    this.id = id;
    this.#iceServers = iceServers;
    this.#callbacks = callbacks;
    this.#maxReceiveBytes = maxReceiveBytes;
  }

  get state() {
    return this.#connection?.connectionState ?? "disconnected";
  }

  get isOpen() {
    return this.#channel?.readyState === "open";
  }

  async startOffer() {
    if (this.#connection) return;
    const connection = this.#createConnection();
    this.#attachChannel(connection.createDataChannel("chat", { ordered: true }));
    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    if (connection.localDescription) this.#callbacks.sendDescription(connection.localDescription);
  }

  async handleOffer(description: RTCSessionDescriptionInit) {
    this.#resetConnection();
    const connection = this.#createConnection();
    await connection.setRemoteDescription(description);
    await this.#flushCandidates();
    const answer = await connection.createAnswer();
    await connection.setLocalDescription(answer);
    if (connection.localDescription) this.#callbacks.sendDescription(connection.localDescription);
  }

  async handleAnswer(description: RTCSessionDescriptionInit) {
    if (!this.#connection) return;
    await this.#connection.setRemoteDescription(description);
    await this.#flushCandidates();
  }

  async addCandidate(candidate: RTCIceCandidateInit) {
    if (!this.#connection?.remoteDescription) {
      this.#pendingCandidates.push(candidate);
      return;
    }
    await this.#connection.addIceCandidate(candidate);
  }

  sendText(text: string) {
    if (!this.isOpen) return false;
    this.#sendControl({ kind: "text", text });
    return true;
  }

  async sendFile(file: File, onProgress: (sent: number, total: number) => void) {
    if (!this.isOpen || this.#outgoing) throw new Error("peer is not ready");
    const transferId = crypto.randomUUID();
    this.#outgoing = { transferId, cancelled: false };

    try {
      this.#sendControl({
        kind: "file-start",
        transferId,
        name: file.name,
        size: file.size,
        mime: file.type,
      });
      await this.#waitFor(transferId, "file-ready", 30_000);

      let sent = 0;
      while (sent < file.size) {
        if (this.#outgoing.cancelled) throw new Error("file transfer cancelled");
        const chunk = await file.slice(sent, sent + CHUNK_BYTES).arrayBuffer();
        await this.#waitForBuffer();
        this.#channel!.send(chunk);
        sent += chunk.byteLength;
        onProgress(sent, file.size);
      }

      this.#sendControl({ kind: "file-end", transferId });
      await this.#waitFor(transferId, "file-complete", 30_000);
    } finally {
      this.#clearWaiters(transferId, new Error("file transfer ended"));
      this.#outgoing = null;
    }
  }

  cancelFile() {
    if (!this.#outgoing) return;
    this.#outgoing.cancelled = true;
    this.#sendControl({ kind: "file-cancel", transferId: this.#outgoing.transferId });
    this.#clearWaiters(this.#outgoing.transferId, new Error("file transfer cancelled"));
  }

  /** Abort an in-progress or pending receive and notify the sender. */
  cancelReceive() {
    if (this.#incoming) {
      const transferId = this.#incoming.offer.transferId;
      this.#incoming = null;
      this.#sendControl({ kind: "file-cancel", transferId });
      this.#callbacks.onReceiveCancelled();
      return;
    }
    if (this.#pendingOffer) {
      const transferId = this.#pendingOffer.transferId;
      this.#pendingOffer = null;
      this.#sendControl({ kind: "file-reject", transferId });
      this.#callbacks.onReceiveCancelled();
    }
  }

  close() {
    const wasReceiving = Boolean(this.#incoming || this.#pendingOffer);
    this.cancelFile();
    if (wasReceiving) this.cancelReceive();
    this.#clearWaiters(undefined, new Error("peer closed"));
    this.#channel?.close();
    this.#connection?.close();
    this.#channel = null;
    this.#connection = null;
    this.#incoming = null;
    this.#pendingOffer = null;
    this.#callbacks.onState("disconnected");
  }

  #createConnection() {
    const connection = new RTCPeerConnection({ iceServers: this.#iceServers });
    this.#connection = connection;
    connection.onicecandidate = ({ candidate }) => {
      if (candidate) this.#callbacks.sendCandidate(candidate.toJSON());
    };
    connection.onconnectionstatechange = () => this.#callbacks.onState(connection.connectionState);
    connection.ondatachannel = ({ channel }) => this.#attachChannel(channel);
    return connection;
  }

  #resetConnection() {
    this.#channel?.close();
    this.#connection?.close();
    this.#channel = null;
    this.#connection = null;
  }

  async #flushCandidates() {
    if (!this.#connection?.remoteDescription) return;
    const candidates = this.#pendingCandidates.splice(0);
    for (const candidate of candidates) await this.#connection.addIceCandidate(candidate);
  }

  #attachChannel(channel: RTCDataChannel) {
    this.#channel = channel;
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = 256 * 1024;
    channel.onmessage = (event) => void this.#handleData(event.data);
  }

  async #handleData(data: unknown) {
    if (typeof data === "string") {
      const control = parseControl(data);
      if (!control) return;
      if (control.kind === "text") return this.#callbacks.onText(control.text);
      return this.#handleControl(control);
    }

    if (!this.#incoming) return;
    const chunk = data instanceof Blob ? await data.arrayBuffer() : data;
    if (!(chunk instanceof ArrayBuffer)) return;
    try {
      const received = this.#incoming.add(chunk);
      this.#callbacks.onReceiveProgress(received, this.#incoming.offer.size);
    } catch {
      const transferId = this.#incoming.offer.transferId;
      this.#incoming = null;
      this.#callbacks.onReceiveCancelled();
      this.#sendControl({ kind: "file-cancel", transferId });
    }
  }

  #handleControl(control: FileControl) {
    const waiterKey = `${control.transferId}:${control.kind}`;
    const waiter = this.#waiters.get(waiterKey);
    if (waiter) {
      clearTimeout(waiter.timeout);
      this.#waiters.delete(waiterKey);
      waiter.resolve();
      return;
    }

    if (control.kind === "file-start") {
      if (this.#pendingOffer || this.#incoming) {
        return this.#sendControl({ kind: "file-reject", transferId: control.transferId });
      }
      const offer = validateFileOffer(control, this.#maxReceiveBytes);
      if (!offer) return this.#sendControl({ kind: "file-reject", transferId: control.transferId });
      this.#pendingOffer = offer;
      this.#callbacks.onFileOffer(offer, {
        accept: () => {
          if (this.#pendingOffer?.transferId !== offer.transferId) return;
          this.#incoming = new FileReceiver(offer);
          this.#pendingOffer = null;
          this.#sendControl({ kind: "file-ready", transferId: offer.transferId });
        },
        reject: () => {
          if (this.#pendingOffer?.transferId !== offer.transferId) return;
          this.#pendingOffer = null;
          this.#sendControl({ kind: "file-reject", transferId: offer.transferId });
        },
      });
      return;
    }

    if (control.kind === "file-end" && this.#incoming?.offer.transferId === control.transferId) {
      try {
        const offer = this.#incoming.offer;
        const blob = this.#incoming.finish();
        this.#callbacks.onFileReceived({ ...offer, blob });
        this.#sendControl({ kind: "file-complete", transferId: offer.transferId });
      } catch {
        this.#sendControl({ kind: "file-cancel", transferId: control.transferId });
      } finally {
        this.#incoming = null;
      }
      return;
    }

    if (control.kind === "file-reject" || control.kind === "file-cancel") {
      if (this.#outgoing?.transferId === control.transferId) this.#outgoing.cancelled = true;
      this.#clearWaiters(control.transferId, new Error("file transfer rejected"));
      let receivingCancelled = false;
      if (this.#incoming?.offer.transferId === control.transferId) {
        this.#incoming = null;
        receivingCancelled = true;
      }
      if (this.#pendingOffer?.transferId === control.transferId) {
        this.#pendingOffer = null;
        receivingCancelled = true;
      }
      if (receivingCancelled) this.#callbacks.onReceiveCancelled();
    }
  }

  #sendControl(control: object) {
    if (this.isOpen) this.#channel!.send(JSON.stringify(control));
  }

  #waitFor(transferId: string, kind: string, milliseconds: number) {
    const key = `${transferId}:${kind}`;
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.#waiters.delete(key);
        reject(new Error(`${kind} timed out`));
      }, milliseconds);
      this.#waiters.set(key, { resolve, reject, timeout });
    });
  }

  #clearWaiters(transferId: string | undefined, error: Error) {
    for (const [key, waiter] of this.#waiters) {
      if (transferId && !key.startsWith(`${transferId}:`)) continue;
      clearTimeout(waiter.timeout);
      waiter.reject(error);
      this.#waiters.delete(key);
    }
  }

  #waitForBuffer() {
    const channel = this.#channel;
    if (!channel || channel.bufferedAmount <= MAX_BUFFERED_BYTES) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const done = () => {
        channel.removeEventListener("close", closed);
        resolve();
      };
      const closed = () => {
        channel.removeEventListener("bufferedamountlow", done);
        reject(new Error("data channel closed"));
      };
      channel.addEventListener("bufferedamountlow", done, { once: true });
      channel.addEventListener("close", closed, { once: true });
    });
  }
}
