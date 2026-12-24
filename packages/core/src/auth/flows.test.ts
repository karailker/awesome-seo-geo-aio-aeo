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

  it("names the shell variables that stop counting once the project has a .env", async () => {
    const ctx = { ...context(["good"], bing), env: { YANDEX_METRICA_TOKEN: "shell-secret" } };

    await authLogin(ctx, "bing");

    expect(said.join("\n")).toContain("YANDEX_METRICA_TOKEN");
    expect(said.join("\n")).not.toContain("shell-secret");
  });

  it("switches Google to a service account and drops the OAuth variable", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const key = join(dir, "sa.json");
    writeFileSync(key, JSON.stringify({ type: "service_account", client_email: "x@y.iam", private_key: privateKey, token_uri: "https://oauth2.googleapis.com/token" }));
    writeFileSync(envFile, "GOOGLE_OAUTH_TOKEN_FILE=/old.json\n");
    const google = respond((url) => (url.includes("/token") ? [200, { access_token: "a" }] : [200, { siteEntry: [{ siteUrl: "sc-domain:example.com" }] }]));

    await expect(authLogin(context(["2", key, ""], google), "google")).resolves.toBe(true);

    expect(env()).toBe(`GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${key}\n`);
  });

  it("still offers a new Google sign-in when the old sign-in file is broken", async () => {
    writeFileSync(join(dir, "broken.json"), "{");
    writeFileSync(envFile, `GOOGLE_OAUTH_TOKEN_FILE=${join(dir, "broken.json")}\n`);

    await expect(authLogin(context(["3", "", ""]), "google")).resolves.toBe(false);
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

describe("Google through gcloud", () => {
  const EMAIL = "awesome-seo@my-project.iam.gserviceaccount.com";
  const keyJson = () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    return JSON.stringify({ type: "service_account", client_email: EMAIL, private_key: privateKey, private_key_id: "kid1", token_uri: "https://oauth2.googleapis.com/token" });
  };
  const google = respond((url) =>
    url.includes("generateAccessToken") ? [200, { accessToken: "sa", expireTime: "2027-01-01T00:00:00Z" }] : url.includes("/token") ? [200, { access_token: "a", expires_in: 3600 }] : [200, {}]);

  // Plays the gcloud CLI. Every command line is recorded.
  function gcloud(ran: string[], options: { keysBlocked?: boolean; accountExists?: boolean; apiKeyErrors?: string[] } = {}) {
    let apiKeyMade = false;
    return (args: string[]) => {
      const line = args.join(" ");
      ran.push(line);
      const reply = (stdout = "", status = 0, stderr = "") => ({ status, stdout, stderr });
      if (line.startsWith("auth list")) return reply("me@example.com\n");
      if (line.startsWith("config get-value")) return reply("my-project\n");
      if (line.startsWith("iam service-accounts describe")) return options.accountExists ? reply() : reply("", 1, "NOT_FOUND");
      if (line.startsWith("iam service-accounts keys create")) {
        if (options.keysBlocked) return reply("", 1, "FAILED_PRECONDITION: Key creation is not allowed on this service account. constraints/iam.disableServiceAccountKeyCreation");
        writeFileSync(args[4]!, keyJson());
      }
      if (line.startsWith("services api-keys create")) {
        const error = options.apiKeyErrors?.shift();
        if (error) return reply("", 1, error);
        apiKeyMade = true;
      }
      if (line.startsWith("services api-keys get-key-string")) return apiKeyMade ? reply("api-key-secret\n") : reply("", 1);
      return reply();
    };
  }
  const yes = (count: number) => Array.from({ length: count }, () => "y");

  it("creates a key, a PageSpeed and CrUX key, and saves both without printing them", async () => {
    const ran: string[] = [];
    // method, project, then one "y" per change: enable APIs, create account, create key, create API key; then the merchant ID
    const ctx = { ...context(["1", "", ...yes(4), ""], google), gcloud: gcloud(ran) };

    await expect(authLogin(ctx, "google")).resolves.toBe(true);

    expect(env()).toMatch(new RegExp(`^GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${join(dir, "config", "google-sa-").replaceAll("\\", "\\\\")}.+\\.json$`, "m"));
    expect(env()).toContain("PAGESPEED_API_KEY=api-key-secret\nCRUX_API_KEY=api-key-secret\n");
    expect(said.join("\n")).not.toContain("api-key-secret");
    expect(said.join("\n")).toContain(EMAIL);
    expect(said.join("\n")).toMatch(/cannot be found/); // Google sometimes does not take a new account at once
    expect(ran.some((r) => r.startsWith("services enable") && r.includes("searchconsole.googleapis.com"))).toBe(true);
  });

  it("uses impersonation when the organization blocks key creation", async () => {
    const adcFile = join(dir, "adc.json");
    writeFileSync(adcFile, JSON.stringify({ type: "authorized_user", client_id: "c", client_secret: "s", refresh_token: "r" }));
    const ran: string[] = [];
    // ...create key (fails), grant the role, then no API key
    const ctx = { ...context(["1", "", ...yes(4), "n", ""], google), gcloud: gcloud(ran, { keysBlocked: true }), adcFile };

    await expect(authLogin(ctx, "google")).resolves.toBe(true);

    expect(env()).toBe(`GOOGLE_IMPERSONATE_SERVICE_ACCOUNT=${EMAIL}\n`);
    expect(ran.some((r) => r.includes("roles/iam.serviceAccountTokenCreator") && r.includes("user:me@example.com"))).toBe(true);
  });

  const creates = (ran: string[]) => ran.filter((r) => r.startsWith("services api-keys create")).length;

  it("says why the API key could not be made, and still saves the Google connection", async () => {
    const ctx = { ...context(["1", "", ...yes(4), ""], google), gcloud: gcloud([], { apiKeyErrors: ["PERMISSION_DENIED: not allowed here"] }) };

    await expect(authLogin(ctx, "google")).resolves.toBe(true);

    expect(said.join("\n")).toContain("PERMISSION_DENIED: not allowed here");
    expect(env()).toContain("GOOGLE_SERVICE_ACCOUNT_KEY_FILE=");
  });

  it("tries the API key again while the just enabled API is not ready", async () => {
    const ran: string[] = [];
    const ctx = { ...context(["1", "", ...yes(4), ""], google), sleep: async () => {}, gcloud: gcloud(ran, { apiKeyErrors: ["PERMISSION_DENIED: API Keys API has not been used in project 1 before or it is disabled."] }) };

    await authLogin(ctx, "google");

    expect(creates(ran)).toBe(2);
    expect(env()).toContain("CRUX_API_KEY=api-key-secret");
  });

  it("keeps a working key instead of making another one when run again", async () => {
    mkdirSync(join(dir, "config"));
    const key = join(dir, "config", "google-sa-x.json");
    writeFileSync(key, keyJson());
    writeFileSync(envFile, `GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${key}\n`);
    const ran: string[] = [];
    // enable APIs, create the API key; nothing about the key file, and no question about deleting it
    const ctx = { ...context(["1", "", "y", "y", ""], google), gcloud: gcloud(ran, { accountExists: true }) };

    await expect(authLogin(ctx, "google")).resolves.toBe(true);

    expect(ran.some((r) => r.startsWith("iam service-accounts keys"))).toBe(false);
    expect(env()).toContain(`GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${key}\n`);
    expect(env()).toContain("PAGESPEED_API_KEY=api-key-secret");
  });

  it("goes by the project's .env, not by what the shell exports", async () => {
    mkdirSync(join(dir, "config"));
    const key = join(dir, "config", "google-sa-x.json");
    writeFileSync(key, keyJson());
    const shell = { GOOGLE_SERVICE_ACCOUNT_KEY_FILE: key, PAGESPEED_API_KEY: "shell-psi", CRUX_API_KEY: "shell-crux" };
    const ctx = { ...context(["1", "", "y", "y", ""], google), env: shell, gcloud: gcloud([], { accountExists: true }) };

    await expect(authLogin(ctx, "google")).resolves.toBe(true);

    // Once .env exists the servers ignore the shell, so the file has to hold everything this setup relies on.
    expect(env()).toContain(`GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${key}\n`);
    expect(env()).toContain("PAGESPEED_API_KEY=api-key-secret\nCRUX_API_KEY=api-key-secret\n");
  });

  it("offers to keep a working key of another account instead of making a new account", async () => {
    const other = join(dir, "other.json");
    writeFileSync(other, keyJson().replace(EMAIL, "older@my-project.iam.gserviceaccount.com"));
    writeFileSync(envFile, `GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${other}\n`);
    const withProperty = respond((url) => (url.includes("/token") ? [200, { access_token: "a", expires_in: 3600 }] : [200, { siteEntry: [{ siteUrl: "sc-domain:example.com" }] }]));
    const ran: string[] = [];
    // method, project, keep (the default), enable APIs, API key, merchant ID
    const ctx = { ...context(["1", "", "", "y", "y", ""], withProperty), gcloud: gcloud(ran) };

    await expect(authLogin(ctx, "google")).resolves.toBe(true);

    expect(ran.some((r) => r.startsWith("iam "))).toBe(false);
    expect(env()).toContain(`GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${other}\n`);
    expect(said.join("\n")).not.toMatch(/as a user/);
  });

  it("changes nothing in the cloud when a step is declined", async () => {
    const ran: string[] = [];

    await expect(authLogin({ ...context(["1", "", "n", ""], google), gcloud: gcloud(ran) }, "google")).resolves.toBe(false);

    expect(ran.filter((r) => /enable|create|add-iam/.test(r))).toEqual([]);
    expect(env()).toBe("");
  });

  it("deletes the key it created, also in Google Cloud, on logout", async () => {
    mkdirSync(join(dir, "config"));
    const key = join(dir, "config", "google-sa-x.json");
    writeFileSync(key, keyJson());
    writeFileSync(envFile, `GOOGLE_SERVICE_ACCOUNT_KEY_FILE=${key}\n`);
    const ran: string[] = [];

    await authLogout({ ...context(["y"]), gcloud: gcloud(ran) }, "google");

    expect(ran).toEqual([`iam service-accounts keys delete kid1 --iam-account=${EMAIL} --project=my-project --quiet`]);
    expect(existsSync(key)).toBe(false);
    expect(env()).toBe("");
  });
});
