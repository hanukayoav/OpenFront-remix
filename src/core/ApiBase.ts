export const FRONTIERX_HOST = "frontierx.dpdns.org";

function usesSameOriginApi(hostname: string): boolean {
  return (
    hostname === FRONTIERX_HOST ||
    hostname.endsWith(".duckdns.org") ||
    hostname.endsWith(".onrender.com")
  );
}

export function resolveApiBase(
  audience: string,
  location?: Pick<Location, "protocol" | "hostname" | "origin">,
): string {
  if (audience === "localhost") {
    return "http://localhost:8787";
  }

  // The desktop renderer runs from an app:// URL. Its API and issuer are
  // determined by the server audience, not the renderer's local origin.
  const webLocation =
    location?.protocol === "http:" || location?.protocol === "https:"
      ? location
      : undefined;
  if (webLocation && usesSameOriginApi(webLocation.hostname)) {
    return `${webLocation.origin}/api`;
  }
  if (usesSameOriginApi(audience)) {
    return `https://${audience}/api`;
  }

  return `https://api.${audience}`;
}
