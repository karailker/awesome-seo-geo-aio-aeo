import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authLogin, authLogout, authSetup, authStatus, type AuthContext } from "./flows.js";

let dir: string;
let envFile: string;
let said: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "auth-flows-"));
  envFile = join(dir, ".env");
  said = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const env = () => (existsSync(envFile) ? readFileSync(envFile, "utf8") : "");

// answers are consumed in the order the flow asks; an unexpected question fails the test.
function context(answers: string[], fetchImpl: typeof fetch = (async () => new Response("{}", { status: 500 })) as typeof fetch): AuthContext {
  const next = async (question: string) => {
    if (!answers.length) throw new Error(`unexpected question: ${question}`);
    return answers.shift()!;
  };
  return { envFile, configDir: join(dir, "config"), env: {}, fetchImpl, prompt: { ask: next, secret: next, say: (line) => void said.push(line) } };
}

const respond = (route: (url: string) => [number, unknown]) =>
  (async (url: unknown) => {
    const [status, body] = route(String(url));
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

const bing = respond((url) => (url.includes("apikey=good") ? [200, { d: [{ Url: "https://example.com/" }] }] : [401, {}]));

describe("authStatus", () => {
  it("reports every service without printing a value", async () => {
    writeFileSync(envFile, "BING_WEBMASTER_API_KEY=good\nPAGESPEED_API_KEY=psi-secret\n");

    const rows = await authStatus(context([], bing));
    const by = Object.fromEntries(rows.map((r) => [r.service, r.check.state]));

    expect(by).toEqual({ google: "missing", yandex: "missing", bing: "ok", pagespeed: "unverified", crux: "missing", shopify: "missing", crawler: "missing" });
    expect(JSON.stringify(rows)).not.toContain("psi-secret");
    expect(JSON.stringify(rows)).not.toContain("good");
  });

  it("calls a refused key rejected and a failed request unreachable", async () => {
    writeFileSync(envFile, "BING_WEBMASTER_API_KEY=bad\nCRUX_API_KEY=k\n");

    const rows = await authStatus(context([], respond((url) => (url.includes("bing") ? [401, {}] : [503, {}]))));
    const by = Object.fromEntries(rows.map((r) => [r.service, r.check.state]));

    expect(by).toMatchObject({ bing: "rejected", crux: "unreachable" });
  });
});

describe("authLogin", () => {
  it("keeps the old key when the new one is rejected", async () => {
    writeFileSync(envFile, "BING_WEBMASTER_API_KEY=good\n");

    await expect(authLogin(context(["bad"], bing), "bing")).resolves.toBe(false);

    expect(env()).toBe("BING_WEBMASTER_API_KEY=good\n");
  });

  it("saves a key that the service accepts and says to reload the plugin", async () => {
    await expect(authLogin(context(["good"], bing), "bing")).resolves.toBe(true);

    expect(env()).toBe("BING_WEBMASTER_API_KEY=good\n");
    expect(said.join("\n")).toContain("/reload-plugins");
    expect(said.join("\n")).toContain(envFile);
    expect(said.join("\n")).not.toContain("good");
  });

  it("switches Google to a service account and drops the OAuth variable", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const key = join(dir, "sa.json");
    writeFileSync(key, JSON.stringify({ type: "service_account", client_email: "x@y.iam", private_key: privateKey, token_uri: "https://oauth2.googleapis.com/token" }));
    writeFileSync(envFile, "GOOGLE_OAUTH_TOKEN_FILE=/old.json\n");
    const google = respond((url) => (url.includes("/token") ? [200, { access_token: "a" }] : [200, { siteEntry: [{ siteUrl: "sc-domain:example.com" }] }]));

    await expect(authLogin(context(["1", key, ""], google), "google")).resolves.toBe(true);

    expect(env()).toBe(`GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${key}\n`);
  });

  it("still offers a new Google sign-in when the old sign-in file is broken", async () => {
    writeFileSync(join(dir, "broken.json"), "{");
    writeFileSync(envFile, `GOOGLE_OAUTH_TOKEN_FILE=${join(dir, "broken.json")}\n`);

    await expect(authLogin(context(["2", "", ""]), "google")).resolves.toBe(false);
  });

  it("does not save an expired Shopify signature", async () => {
    await expect(authLogin(context(["shop.example", 'sig1=("@authority");keyid="k";expires=100', "sig1=:abc:"]), "shopify")).resolves.toBe(false);

    expect(env()).toBe("");
  });

  it("saves only the Yandex token that its service accepts", async () => {
    const yandex = respond((url) => (url.includes("webmaster") ? [200, { user_id: 1 }] : [403, {}]));

    await authLogin(context(["", "wtoken", "mtoken", "123"], yandex), "yandex");

    expect(env()).toBe("YANDEX_WEBMASTER_TOKEN=wtoken\n");
  });
});

describe("authLogout", () => {
  it("removes the key", async () => {
    writeFileSync(envFile, "BING_WEBMASTER_API_KEY=k\nKEEP=1\n");

    await authLogout(context([]), "bing");

    expect(env()).toBe("KEEP=1\n");
  });

  it("revokes and deletes the Google OAuth token it created", async () => {
    mkdirSync(join(dir, "config"));
    const token = join(dir, "config", "google.json");
    writeFileSync(token, JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "r", scopes: [], created_at: "2026-12-24T00:00:00.000Z" }));
    writeFileSync(envFile, `GOOGLE_OAUTH_TOKEN_FILE=${token}\n`);
    const urls: string[] = [];

    await authLogout(context([], respond((url) => (urls.push(url), [200, {}]))), "google");

    expect(urls[0]).toContain("oauth2.googleapis.com/revoke");
    expect(existsSync(token)).toBe(false);
    expect(env()).toBe("");
  });
});

describe("authSetup", () => {
  it("walks every service and changes nothing when each is skipped", async () => {
    writeFileSync(envFile, "BING_WEBMASTER_API_KEY=good\n");

    await authSetup(context(["s", "s", "k", "s", "s", "s", "s"], bing));

    expect(env()).toBe("BING_WEBMASTER_API_KEY=good\n");
  });
});
