const AVATAR_HUES = [12, 32, 48, 160, 188, 220, 265, 300, 340];

export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(digits)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(digits)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(digits)} GB`;
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return "—";
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatEta(remainingBytes: number, bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return "计算中…";
  const seconds = Math.ceil(remainingBytes / bytesPerSecond);
  if (seconds < 60) return `约 ${seconds} 秒`;
  if (seconds < 3600) return `约 ${Math.ceil(seconds / 60)} 分钟`;
  return `约 ${(seconds / 3600).toFixed(1)} 小时`;
}

/** Deterministic soft avatar color from a user id. */
export function avatarTone(id: string): { bg: string; fg: string } {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  const hue = AVATAR_HUES[hash % AVATAR_HUES.length];
  return {
    bg: `oklch(0.92 0.04 ${hue})`,
    fg: `oklch(0.42 0.12 ${hue})`,
  };
}

export function initials(name: string, fallback = "?"): string {
  const trimmed = name.trim();
  if (!trimmed) return fallback;
  // First code unit is enough for nicknames (CJK / Latin); avoid emoji edge cases.
  const first = trimmed.charAt(0);
  return first.toUpperCase() || fallback;
}
