export type TextToken = { kind: "text" | "link"; value: string };

const WEB_URL = /https?:\/\/[^\s<]+/giu;

export function linkify(text: string): TextToken[] {
  const tokens: TextToken[] = [];
  let offset = 0;

  for (const match of text.matchAll(WEB_URL)) {
    const index = match.index;
    if (index > offset) tokens.push({ kind: "text", value: text.slice(offset, index) });
    tokens.push({ kind: "link", value: match[0] });
    offset = index + match[0].length;
  }

  if (offset < text.length) tokens.push({ kind: "text", value: text.slice(offset) });
  return tokens.length ? tokens : [{ kind: "text", value: text }];
}
