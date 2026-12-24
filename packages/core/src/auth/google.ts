// Google access tokens for Search Console, GA4 and Merchant Center: from a service account key file, from a service
// account impersonated with the gcloud sign-in, or from an OAuth sign-in (`awesome-seo auth login google`). Keys and
// tokens are never logged or put in an error message.
import { createSign, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { CodeChallengeMethod, GoogleAuth, Impersonated, OAuth2Client } from "google-auth-library";
import { authHint } from "./hint.js";

export const SEARCH_CONSOLE_READONLY_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const SEARCH_CONSOLE_WRITE_SCOPE = "https://www.googleapis.com/auth/webmasters";
export const GOOGLE_LOGIN_SCOPES = [
  SEARCH_CONSOLE_READONLY_SCOPE,
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/content", // Merchant Center has no read-only scope
];
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const LOGIN_TIMEOUT_MS = 5 * 60_000;

// Stable error codes from docs/MCP.md.
export type ErrorCode =
  | "AUTH_MISSING"
  | "AUTH_EXPIRED"
  | "PERMISSION_DENIED"
  | "QUOTA_EXCEEDED"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "INVALID_INPUT"
  | "TIMEOUT";

export class GoogleError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export type AccessTokens = { getToken(): Promise<string> };

export type ServiceAccount = { client_email: string; private_key: string; token_uri: string };

export function loadServiceAccount(path: string): ServiceAccount {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    // Do not include the parser message: it can quote file content.
    throw new GoogleError("AUTH_MISSING", "Key file could not be read as JSON", false);
  }
  const { type, client_email, private_key, token_uri } = raw;
  if (type !== "service_account" || typeof client_email !== "string" || typeof private_key !== "string" || typeof token_uri !== "string") {
    throw new GoogleError("AUTH_MISSING", "Key file is not a service account key", false);
  }
  return { client_email, private_key, token_uri };
}

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

export function buildAssertion(sa: ServiceAccount, scope: string, nowSeconds: number): string {
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: sa.client_email,
    scope,
    aud: sa.token_uri,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
  return `${unsigned}.${signature}`;
}

// Service account tokens. Caches the access token until 60 seconds before expiry.
export class TokenProvider implements AccessTokens {
  private cached: { token: string; expiresAt: number } | null = null;

  constructor(
    private readonly sa: ServiceAccount,
    private readonly scope: string,
    private readonly fetchImpl: typeof fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async getToken(): Promise<string> {
    if (this.cached && this.cached.expiresAt - 60_000 > this.now()) return this.cached.token;

    const assertion = buildAssertion(this.sa, this.scope, Math.floor(this.now() / 1000));
    const res = await this.fetchImpl(this.sa.token_uri, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
    if (!res.ok || !body.access_token) {
      // invalid_grant: the key was revoked or the service account was deleted.
      if (body.error === "invalid_grant") throw new GoogleError("AUTH_EXPIRED", `Service account key was rejected. ${authHint("google")}`, false);
      throw new GoogleError("UPSTREAM_ERROR", `Token endpoint returned HTTP ${res.status}`, res.status >= 500);
    }
    this.cached = { token: body.access_token, expiresAt: this.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }
}

export type OAuthTokenFile = {
  client_id: string;
  client_secret: string;
  refresh_token: string;
  scopes: string[];
  created_at: string;
  refresh_token_expires_at?: string;
};

export function readTokenFile(path: string): OAuthTokenFile {
  let raw: Partial<OAuthTokenFile>;
  try {
    raw = JSON.parse(readFileSync(path, "utf8")) as Partial<OAuthTokenFile>;
  } catch {
    throw new GoogleError("AUTH_MISSING", `The Google sign-in file could not be read. ${authHint("google")}`, false);
  }
  if (typeof raw.client_id !== "string" || typeof raw.client_secret !== "string" || typeof raw.refresh_token !== "string" || !Array.isArray(raw.scopes)) {
    throw new GoogleError("AUTH_MISSING", `The Google sign-in file is not one this tool wrote. ${authHint("google")}`, false);
  }
  return raw as OAuthTokenFile;
}

// google-auth-library sends through gaxios; this hands it our fetch (tests use a recorded one).
const transport = (fetchImpl?: typeof fetch) => (fetchImpl ? { transporterOptions: { fetchImplementation: fetchImpl } } : {});

function oauthTokens(path: string, scope: string, fetchImpl?: typeof fetch): AccessTokens {
  const file = readTokenFile(path);
  const granted = file.scopes.includes(scope) || (scope === SEARCH_CONSOLE_READONLY_SCOPE && file.scopes.includes(SEARCH_CONSOLE_WRITE_SCOPE));
  if (!granted) {
    const flag = scope === SEARCH_CONSOLE_WRITE_SCOPE ? " --write" : "";
    throw new GoogleError("PERMISSION_DENIED", `The Google sign-in did not grant this access. ${authHint(`google${flag}`)}`, false);
  }
  const client = new OAuth2Client({ clientId: file.client_id, clientSecret: file.client_secret, ...transport(fetchImpl) });
  client.setCredentials({ refresh_token: file.refresh_token });
  return {
    async getToken() {
      try {
        const { token } = await client.getAccessToken(); // cached by the library until shortly before expiry
        if (token) return token;
        throw new GoogleError("UPSTREAM_ERROR", "Google returned no access token", true);
      } catch (err) {
        if (err instanceof GoogleError) throw err;
        const response = (err as { response?: { status?: number; data?: { error?: string } } }).response;
        if (response?.data?.error === "invalid_grant") throw new GoogleError("AUTH_EXPIRED", `The Google sign-in has expired or was revoked. ${authHint("google")}`, false);
        // The library's own message can carry request details, so it is not passed on.
        throw new GoogleError("UPSTREAM_ERROR", `Google token request failed${response?.status ? ` (HTTP ${response.status})` : ""}`, true);
      }
    },
  };
}

// For organizations that forbid key files: the gcloud application sign-in asks for the service account's token.
// It needs the role roles/iam.serviceAccountTokenCreator on that account.
// VERIFY: that generateAccessToken grants the Search Console, Analytics and Merchant scopes; not yet run live.
function impersonatedTokens(email: string, scope: string, fetchImpl?: typeof fetch, adcFile?: string): AccessTokens {
  let client: Impersonated | null = null;
  return {
    async getToken() {
      try {
        if (!client) {
          const auth = new GoogleAuth({ keyFilename: adcFile, scopes: "https://www.googleapis.com/auth/cloud-platform", clientOptions: transport(fetchImpl) });
          client = new Impersonated({ sourceClient: (await auth.getClient()) as OAuth2Client, targetPrincipal: email, targetScopes: [scope], lifetime: 3600 });
        }
        const { token } = await client.getAccessToken();
        if (token) return token;
        throw new GoogleError("UPSTREAM_ERROR", "Google returned no access token", true);
      } catch (err) {
        if (err instanceof GoogleError) throw err;
        const response = (err as { response?: { status?: number; data?: { error?: unknown } } }).response;
        if (!response && /default credentials/i.test((err as Error).message)) {
          throw new GoogleError("AUTH_MISSING", `gcloud has no application sign-in. Run "gcloud auth application-default login".`, false);
        }
        if (response?.data?.error === "invalid_grant") throw new GoogleError("AUTH_EXPIRED", `The gcloud application sign-in has expired. Run "gcloud auth application-default login".`, false);
        if (response?.status === 403 || response?.status === 404) {
          throw new GoogleError("PERMISSION_DENIED", `Your gcloud account may not act as ${email}: it needs roles/iam.serviceAccountTokenCreator on it. ${authHint("google")}`, false);
        }
        throw new GoogleError("UPSTREAM_ERROR", `Google token request failed${response?.status ? ` (HTTP ${response.status})` : ""}`, true);
      }
    },
  };
}

// An OAuth sign-in wins when several are set; `auth login google` leaves only one of them.
export function googleTokens(env: NodeJS.ProcessEnv, scope: string, fetchImpl?: typeof fetch, adcFile?: string): AccessTokens {
  if (env.GOOGLE_OAUTH_TOKEN_FILE) return oauthTokens(env.GOOGLE_OAUTH_TOKEN_FILE, scope, fetchImpl);
  if (env.GOOGLE_IMPERSONATE_SERVICE_ACCOUNT) return impersonatedTokens(env.GOOGLE_IMPERSONATE_SERVICE_ACCOUNT, scope, fetchImpl, adcFile);
  if (env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE) return new TokenProvider(loadServiceAccount(env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE), scope, fetchImpl ?? fetch);
  throw new GoogleError("AUTH_MISSING", `Google is not connected. ${authHint("google")}`, false);
}

// Installed-app flow with PKCE and a one-time loopback address.
// Source: https://developers.google.com/identity/protocols/oauth2/native-app
export async function googleOAuthLogin(options: {
  clientId: string;
  clientSecret: string;
  scopes: string[];
  openUrl: (url: string) => void;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<OAuthTokenFile> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  let timer: NodeJS.Timeout | undefined;
  try {
    const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const client = new OAuth2Client({ clientId: options.clientId, clientSecret: options.clientSecret, redirectUri, ...transport(options.fetchImpl) });
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    const state = randomBytes(24).toString("base64url");
    const code = new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Sign-in timed out. Run the command again.")), options.timeoutMs ?? LOGIN_TIMEOUT_MS);
      server.on("request", (request, response) => {
        const query = new URL(request.url ?? "/", redirectUri).searchParams;
        if (!query.has("code") && !query.has("error")) return void response.writeHead(404).end(); // favicon and the like
        const problem = query.get("state") !== state ? "the answer has another state" : query.get("error");
        response.writeHead(problem ? 400 : 200, { "content-type": "text/plain; charset=utf-8", connection: "close" });
        response.end(problem ? "Sign-in failed. Go back to the terminal." : "Signed in. You can close this tab and go back to the terminal.");
        if (problem) reject(new Error(`Sign-in failed: ${problem.replace(/[^\w ]/g, "")}`));
        else resolve(query.get("code")!);
      });
    });
    options.openUrl(
      client.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        scope: options.scopes,
        state,
        code_challenge: codeChallenge!,
        code_challenge_method: CodeChallengeMethod.S256,
      }),
    );
    const { tokens } = await client.getToken({ code: await code, codeVerifier });
    if (!tokens.refresh_token) throw new Error("Google sent no refresh token. Run the command again.");
    const expiresIn = (tokens as { refresh_token_expires_in?: number }).refresh_token_expires_in;
    return {
      client_id: options.clientId,
      client_secret: options.clientSecret,
      refresh_token: tokens.refresh_token,
      scopes: tokens.scope?.split(" ") ?? options.scopes,
      created_at: new Date().toISOString(),
      ...(expiresIn ? { refresh_token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString() } : {}),
    };
  } finally {
    clearTimeout(timer);
    server.closeAllConnections();
    server.close();
  }
}

export async function revokeGoogleToken(refreshToken: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(REVOKE_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshToken }),
      signal: AbortSignal.timeout(30_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
