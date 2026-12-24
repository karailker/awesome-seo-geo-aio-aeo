// Yandex OAuth device code flow: the user types a short code on Yandex's page, this polls for the token.
// VERIFY: endpoints and fields from https://yandex.com/dev/id/doc/en/codes/screen-code-oauth, not yet run live. The page
// lists client_secret as optional but documents no PKCE alternative for this flow.
const BASE = "https://oauth.yandex.com";

export async function yandexDeviceLogin(options: {
  clientId: string;
  clientSecret: string;
  show: (userCode: string, verificationUrl: string) => void;
  fetchImpl: typeof fetch;
  sleep?: (ms: number) => Promise<unknown>;
  now?: () => number;
}): Promise<{ accessToken: string; expiresInSeconds: number | null }> {
  const sleep = options.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  const now = options.now ?? Date.now;
  const post = async (path: string, params: Record<string, string>) => {
    let res: Response;
    try {
      res = await options.fetchImpl(`${BASE}${path}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(params).toString(),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error("Could not reach Yandex.");
    }
    return (await res.json().catch(() => ({}))) as Record<string, unknown>;
  };
  // Only Yandex's error code is shown; its description is free text.
  const failure = (body: Record<string, unknown>) => new Error(`Yandex refused the request: ${String(body.error ?? "no error code").replace(/\W/g, "")}`);

  const code = await post("/device/code", { client_id: options.clientId });
  if (typeof code.device_code !== "string" || typeof code.user_code !== "string") throw failure(code);
  options.show(code.user_code, String(code.verification_url));
  const interval = Number(code.interval) || 5;
  const deadline = now() + (Number(code.expires_in) || 300) * 1000;
  while (now() + interval * 1000 < deadline) {
    await sleep(interval * 1000);
    const token = await post("/token", { grant_type: "device_code", code: code.device_code, client_id: options.clientId, client_secret: options.clientSecret });
    if (typeof token.access_token === "string") return { accessToken: token.access_token, expiresInSeconds: Number(token.expires_in) || null };
    if (token.error !== "authorization_pending") throw failure(token);
  }
  throw new Error("The code expired before it was entered. Run the command again.");
}
