export function roomIdFromPath(pathname: string, baseUrl: string) {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const appPath =
    pathname === base.slice(0, -1)
      ? ""
      : pathname.startsWith(base)
        ? pathname.slice(base.length)
        : "";
  const segment = appPath.split("/").find(Boolean);
  if (!segment) return null;
  try {
    return decodeURIComponent(segment).slice(0, 32) || null;
  } catch {
    return null;
  }
}
