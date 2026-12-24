// Stable error codes from docs/MCP.md, shared with core. Messages never include keys, tokens, or response bodies.
import { authHint, GoogleError as GscError, type ErrorCode } from "@karailker/awesome-seo-core";

export { GscError, type ErrorCode };

// api names the service in the message. The default is Search Console, the original caller.
export function fromHttpStatus(status: number, api = "Search Console API"): GscError {
  const message = `${api} returned HTTP ${status}`;
  if (status === 400) return new GscError("INVALID_INPUT", message, false);
  if (status === 401) return new GscError("AUTH_EXPIRED", `${message}. ${authHint("google")}`, false);
  if (status === 403) return new GscError("PERMISSION_DENIED", message, false);
  if (status === 404) return new GscError("NOT_FOUND", message, false);
  if (status === 429) return new GscError("RATE_LIMITED", message, true);
  return new GscError("UPSTREAM_ERROR", message, status >= 500);
}
