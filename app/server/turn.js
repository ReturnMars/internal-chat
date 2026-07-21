import { createHmac } from "node:crypto";

const TURN_URLS = [
  "turn:stun.sneezio.com:3478?transport=udp",
  "turn:stun.sneezio.com:3478?transport=tcp",
];

export function createTurnIceServers({ sharedSecret, now = Date.now }) {
  if (!sharedSecret) return () => [];

  return (peerId) => {
    const username = `${Math.floor(now() / 1000) + 86_400}:${peerId}`;
    return [
      {
        urls: TURN_URLS,
        username,
        credential: createHmac("sha1", sharedSecret).update(username).digest("base64"),
      },
    ];
  };
}
