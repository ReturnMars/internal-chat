export interface FileOffer {
  transferId: string;
  name: string;
  size: number;
  mime: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateFileOffer(value: unknown, maxBytes: number): FileOffer | null {
  if (!isObject(value)) return null;
  const { transferId, name, size } = value;
  const mime = typeof value.mime === "string" ? value.mime : "";
  if (
    typeof transferId !== "string" ||
    transferId.length === 0 ||
    transferId.length > 64 ||
    typeof name !== "string" ||
    name.length === 0 ||
    name.length > 255 ||
    typeof size !== "number" ||
    !Number.isSafeInteger(size) ||
    size < 0 ||
    size > maxBytes ||
    mime.length > 128
  ) {
    return null;
  }
  return { transferId, name, size, mime };
}

export class FileReceiver {
  readonly offer: FileOffer;
  receivedBytes = 0;
  #chunks: ArrayBuffer[] = [];

  constructor(offer: FileOffer) {
    this.offer = offer;
  }

  add(chunk: ArrayBuffer) {
    if (this.receivedBytes + chunk.byteLength > this.offer.size) {
      throw new Error("file exceeds declared size");
    }
    this.#chunks.push(chunk);
    this.receivedBytes += chunk.byteLength;
    return this.receivedBytes;
  }

  finish() {
    if (this.receivedBytes !== this.offer.size) throw new Error("file is incomplete");
    const blob = new Blob(this.#chunks, { type: this.offer.mime });
    this.#chunks = [];
    return blob;
  }
}
