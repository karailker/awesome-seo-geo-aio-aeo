import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GOOGLE_LOGIN_SCOPES, googleOAuthLogin, googleTokens } from "./google.js";

const READONLY = "https://www.googleapis.com/auth/webmasters.readonly";
const WRITE = "https://www.googleapis.com/auth/webmasters";

let dir: string;
let tokenFile: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "google-auth-"));
  tokenFile = join(dir, "token.json");
  writeFileSync(tokenFile, JSON.stringify({ client_id: "cid", client_secret: "csecret", refresh_token: "rtoken", scopes: [READONLY], created_at: "2026-12-24T00:00:00.000Z" }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function fakeFetch(status: number, body: unknown) {
  const bodies: string[] = [];
  const impl = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ""));
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { impl, bodies };
}

describe("googleTokens", () => {
  it("names the login command when nothing is configured", () => {
    expect(() => googleTokens({}, READONLY)).toThrow(/auth login google/);
  });

  it("gets an access token with the stored refresh token", async () => {
    const { impl, bodies } = fakeFetch(200, { access_token: "atoken", expires_in: 3600, token_type: "Bearer" });

    const token = await googleTokens({ GOOGLE_OAUTH_TOKEN_FILE: tokenFile }, READONLY, impl).getToken();

    expect(token).toBe("atoken");
    expect(bodies[0]).toContain("grant_type=refresh_token");
  });

  it("reports a rejected refresh token as expired, without the token", async () => {
    const { impl } = fakeFetch(400, { error: "invalid_grant" });

    const error = await googleTokens({ GOOGLE_OAUTH_TOKEN_FILE: tokenFile }, READONLY, impl).getToken().catch((e: Error & { code?: string }) => e);

    expect(error).toMatchObject({ code: "AUTH_EXPIRED" });
    expect((error as Error).message).toMatch(/auth login google/);
    expect((error as Error).message).not.toContain("rtoken");
  });

  it("refuses a scope that the login did not grant", () => {
    expect(() => googleTokens({ GOOGLE_OAUTH_TOKEN_FILE: tokenFile }, WRITE)).toThrow(/--write/);
  });
});

describe("googleOAuthLogin", () => {
  // The browser is played by a request to the loopback address the URL names.
  const browser = (answer: (state: string) => string, seen: URL[] = []) => (url: string) => {
    const parsed = new URL(url);
    seen.push(parsed);
    void fetch(`${parsed.searchParams.get("redirect_uri")}/?${answer(parsed.searchParams.get("state")!)}`).catch(() => {});
  };

  it("exchanges the code with PKCE and returns what a later run needs", async () => {
    const { impl, bodies } = fakeFetch(200, { access_token: "a", refresh_token: "r", expires_in: 3600, scope: GOOGLE_LOGIN_SCOPES.join(" "), token_type: "Bearer" });
    const seen: URL[] = [];

    const token = await googleOAuthLogin({ clientId: "cid", clientSecret: "s", scopes: GOOGLE_LOGIN_SCOPES, fetchImpl: impl, openUrl: browser((state) => `state=${state}&code=abc`, seen) });

    expect(token).toMatchObject({ client_id: "cid", refresh_token: "r", scopes: GOOGLE_LOGIN_SCOPES });
    expect(seen[0]!.searchParams.get("code_challenge_method")).toBe("S256");
    expect(seen[0]!.searchParams.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(bodies[0]).toContain("code_verifier=");
  });

  it("refuses an answer with another state", async () => {
    const { impl, bodies } = fakeFetch(200, {});

    await expect(googleOAuthLogin({ clientId: "cid", clientSecret: "s", scopes: GOOGLE_LOGIN_SCOPES, fetchImpl: impl, openUrl: browser(() => "state=other&code=abc") })).rejects.toThrow(/state/);
    expect(bodies).toEqual([]);
  });

  it("gives up after the time limit", async () => {
    await expect(googleOAuthLogin({ clientId: "cid", clientSecret: "s", scopes: GOOGLE_LOGIN_SCOPES, openUrl: () => {}, timeoutMs: 50 })).rejects.toThrow(/timed out/);
  });
});
