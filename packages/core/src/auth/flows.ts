// `awesome-seo auth`: status, login, logout and setup for every account and key the plugin uses. A new credential is
// checked before it replaces the old one. Nothing here prints a value.
// VERIFY: the check endpoints for Bing (GetUserSites), CrUX, Yandex Webmaster (/v4/user) and Metrica (counters).
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { loadProjectEnv, parseEnvFile, SERVER_ENV_NAMES } from "../env.js";
import { updateEnvFile } from "./env-file.js";
import { gcloudSetup, runGcloud, type Gcloud } from "./gcloud.js";
import { GOOGLE_LOGIN_SCOPES, GoogleError, SEARCH_CONSOLE_READONLY_SCOPE, SEARCH_CONSOLE_WRITE_SCOPE, googleOAuthLogin, googleTokens, readTokenFile, revokeGoogleToken } from "./google.js";
import { yandexDeviceLogin } from "./yandex.js";

export type Check = { state: "ok" | "missing" | "rejected" | "expired" | "unreachable" | "unverified" | "invalid"; detail: string; properties?: number };
export type Prompter = { ask(question: string): Promise<string>; secret(question: string): Promise<string>; say(line: string): void };
export type AuthContext = {
  envFile: string;
  configDir: string;
  env: NodeJS.ProcessEnv;
  prompt: Prompter;
  fetchImpl: typeof fetch;
  client?: string; // --client: OAuth client JSON
  write?: boolean; // --write: also ask Google for sitemap submission
  sleep?: (ms: number) => Promise<unknown>;
  gcloud?: Gcloud;
  adcFile?: string; // gcloud application sign-in file, when not at its usual place
};

type Values = NodeJS.ProcessEnv;
export type Changes = Record<string, string | null>;
// after runs once the changes are written: old sign-ins and keys are removed only when nothing points at them.
type LoginResult = { changes: Changes; problems: string[]; after?: () => Promise<void> };
type Service = {
  title: string;
  names: string[];
  check(values: Values, ctx: AuthContext): Promise<Check>;
  login(values: Values, ctx: AuthContext): Promise<LoginResult>;
  logout?(values: Values, ctx: AuthContext): Promise<void>; // before the names are removed
};

const CRAWLER_NAMES = ["AWESOME_SEO_CONTACT_URL", "CHROME_PATH", "AWESOME_SEO_CRAWL_SIGNATURE_HOST", "AWESOME_SEO_CRAWL_SIGNATURE_INPUT", "AWESOME_SEO_CRAWL_SIGNATURE"];

const missing: Check = { state: "missing", detail: "not set" };
const usable = (check: Check): boolean => check.state === "ok" || check.state === "unverified";

// The settings as the servers and the crawler see them.
function settings(ctx: AuthContext): Values {
  const view = { ...ctx.env };
  for (const warning of loadProjectEnv(ctx.envFile, view).warnings) ctx.prompt.say(warning);
  const file = existsSync(ctx.envFile) ? parseEnvFile(readFileSync(ctx.envFile, "utf8")) : {};
  for (const name of CRAWLER_NAMES) if (file[name]) view[name] = file[name];
  return view;
}

function userPath(ctx: AuthContext, path: string): string {
  return path.startsWith("~/") ? resolve(homedir(), path.slice(2)) : resolve(dirname(ctx.envFile), path);
}

// One request that only reads. The URL can hold a key, so no error text is passed on.
async function probe(ctx: AuthContext, service: string, url: string, init: RequestInit = {}, acceptNotFound = false): Promise<Check & { body?: unknown }> {
  try {
    const res = await ctx.fetchImpl(url, { ...init, signal: AbortSignal.timeout(30_000) });
    if (res.ok || (acceptNotFound && res.status === 404)) return { state: "ok", detail: `${service} accepted it`, body: await res.json().catch(() => null) };
    const state = [400, 401, 403].includes(res.status) ? "rejected" : "unreachable";
    return { state, detail: `${service} returned HTTP ${res.status}` };
  } catch {
    return { state: "unreachable", detail: `${service} could not be reached` };
  }
}

const accept = (changes: Changes, check: Check) => (usable(check) ? { changes, problems: [] } : { changes: {}, problems: [check.detail] });
const nothing = { changes: {}, problems: [] };

// A single API key: ask, check, save.
function keyService(title: string, name: string, where: string, check: (key: string, ctx: AuthContext) => Promise<Check>): Service {
  return {
    title,
    names: [name],
    check: async (values, ctx) => (values[name] ? check(values[name], ctx) : missing),
    async login(_values, ctx) {
      ctx.prompt.say(where);
      const key = (await ctx.prompt.secret(`${title} key (empty to keep the current one): `)).trim();
      return key ? accept({ [name]: key }, await check(key, ctx)) : nothing;
    },
  };
}

// ---- Google

const ownFile = (ctx: AuthContext, path: string): boolean => resolve(path).startsWith(resolve(ctx.configDir) + sep);

// Revokes and deletes a sign-in file this tool created. Other files are left alone.
async function dropSignIn(ctx: AuthContext, path: string | undefined): Promise<void> {
  if (!path || !ownFile(ctx, path) || !existsSync(path)) return;
  let revoked = false;
  try {
    revoked = await revokeGoogleToken(readTokenFile(path).refresh_token, ctx.fetchImpl);
  } catch {
    // an unreadable file is still removed
  }
  rmSync(path, { force: true });
  ctx.prompt.say(revoked ? "The Google sign-in was revoked and its file deleted." : "The sign-in file was deleted, but Google did not confirm the revocation. Remove the access at https://myaccount.google.com/permissions.");
}

// A key gcloud made for this tool stays valid until it is deleted in Google Cloud.
async function dropKey(ctx: AuthContext, path: string | undefined): Promise<void> {
  if (!path || !ownFile(ctx, path) || !basename(path).startsWith("google-sa-") || !existsSync(path)) return;
  let key: { client_email?: string; private_key_id?: string };
  try {
    key = JSON.parse(readFileSync(path, "utf8")) as typeof key;
  } catch {
    key = {};
  }
  const { client_email, private_key_id } = key;
  if (!client_email?.includes("@") || !private_key_id) return void ctx.prompt.say(`The old key file ${path} could not be read; check the service account's keys in Google Cloud.`);
  const args = ["iam", "service-accounts", "keys", "delete", private_key_id, `--iam-account=${client_email}`, `--project=${client_email.split("@")[1]!.split(".")[0]}`, "--quiet"];
  const answer = (await ctx.prompt.ask(`Delete the old key of ${client_email} in Google Cloud and on this computer? [y/N] `)).trim().toLowerCase();
  if (answer === "y" && (ctx.gcloud ?? runGcloud)(args).status === 0) rmSync(path, { force: true });
  else ctx.prompt.say(`The old key is still valid; its file is ${path}.`);
}

async function checkGoogle(values: Values, ctx: AuthContext): Promise<Check> {
  const file = values.GOOGLE_OAUTH_TOKEN_FILE;
  const impersonated = values.GOOGLE_IMPERSONATE_SERVICE_ACCOUNT;
  if (!file && !impersonated && !values.GOOGLE_SERVICE_ACCOUNT_KEY_FILE) return missing;
  try {
    const token = await googleTokens(values, SEARCH_CONSOLE_READONLY_SCOPE, ctx.fetchImpl, ctx.adcFile).getToken();
    const sites = await probe(ctx, "Search Console API", "https://www.googleapis.com/webmasters/v3/sites", { headers: { authorization: `Bearer ${token}` } });
    if (!usable(sites)) return { state: sites.state, detail: `${sites.detail}. Is the Search Console API enabled in the Google Cloud project?` };
    const count = (sites.body as { siteEntry?: unknown[] } | null)?.siteEntry?.length ?? 0;
    const expires = file ? readTokenFile(file).refresh_token_expires_at : undefined;
    const method = file ? "signed in with OAuth" : impersonated ? "service account through gcloud" : "service account";
    return { state: "ok", properties: count, detail: `${method}, ${count} Search Console properties${expires ? `, sign-in ends ${expires.slice(0, 10)}` : ""}` };
  } catch (err) {
    if (!(err instanceof GoogleError)) return { state: "unreachable", detail: "Google could not be reached" };
    const state = err.code === "AUTH_EXPIRED" ? "expired" : err.code === "AUTH_MISSING" ? "invalid" : err.retryable ? "unreachable" : "rejected";
    return { state, detail: err.message };
  }
}

function clientFromFile(path: string): { clientId: string; clientSecret: string } {
  let installed: { client_id?: unknown; client_secret?: unknown } | undefined;
  try {
    installed = (JSON.parse(readFileSync(path, "utf8")) as { installed?: typeof installed }).installed;
  } catch {
    throw new Error("The OAuth client file could not be read as JSON.");
  }
  if (typeof installed?.client_id !== "string" || typeof installed.client_secret !== "string") {
    throw new Error('Not a "Desktop app" OAuth client file. Create one in Google Cloud under APIs & Services, Credentials.');
  }
  return { clientId: installed.client_id, clientSecret: installed.client_secret };
}

// Signs in, checks the result from a temporary file, and only then puts it in place.
async function oauthSignIn(values: Values, ctx: AuthContext): Promise<LoginResult> {
  const current = values.GOOGLE_OAUTH_TOKEN_FILE;
  let reusable = null;
  try {
    reusable = current ? readTokenFile(current) : null;
  } catch {
    // a broken old file must not stop a new sign-in
  }
  const path = ctx.client ?? (await ctx.prompt.ask(`Path to the "Desktop app" OAuth client JSON${reusable ? " (empty to use the same client)" : ""}: `)).trim();
  if (!path && !reusable) return nothing;
  const client = path ? clientFromFile(userPath(ctx, path)) : { clientId: reusable!.client_id, clientSecret: reusable!.client_secret };
  const token = await googleOAuthLogin({
    ...client,
    scopes: ctx.write ? [...GOOGLE_LOGIN_SCOPES, SEARCH_CONSOLE_WRITE_SCOPE] : GOOGLE_LOGIN_SCOPES,
    fetchImpl: ctx.fetchImpl,
    openUrl: (url) => ctx.prompt.say(`Open this address in a browser on this computer:\n${url}`),
  });
  const project = dirname(resolve(ctx.envFile));
  const target = join(ctx.configDir, `google-${basename(project)}-${createHash("sha256").update(project).digest("hex").slice(0, 8)}.json`);
  const temp = `${target}.new`;
  mkdirSync(ctx.configDir, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(temp, JSON.stringify(token), { mode: 0o600 });
    chmodSync(temp, 0o600);
    const check = await checkGoogle({ GOOGLE_OAUTH_TOKEN_FILE: temp }, ctx);
    if (!usable(check)) return accept({}, check);
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
  return {
    changes: { GOOGLE_OAUTH_TOKEN_FILE: target, GOOGLE_SERVICE_ACCOUNT_KEY_FILE: null, GOOGLE_IMPERSONATE_SERVICE_ACCOUNT: null },
    problems: [],
    after: () => dropKey(ctx, values.GOOGLE_SERVICE_ACCOUNT_KEY_FILE),
  };
}

const google: Service = {
  title: "Google (Search Console, GA4, Merchant Center)",
  names: ["GOOGLE_SERVICE_ACCOUNT_KEY_FILE", "GOOGLE_OAUTH_TOKEN_FILE", "GOOGLE_IMPERSONATE_SERVICE_ACCOUNT", "GOOGLE_MERCHANT_ACCOUNT_ID"],
  check: checkGoogle,
  async login(values, ctx) {
    const method = (await ctx.prompt.ask("1) set it up with gcloud  2) use a service account key file I have  3) sign in with my Google account (OAuth client file)  (empty to keep): ")).trim();
    let result: LoginResult = nothing;
    // What the new setting replaces is removed afterwards.
    const replaced = (changes: Changes) => async () => {
      await dropSignIn(ctx, values.GOOGLE_OAUTH_TOKEN_FILE);
      if (changes.GOOGLE_SERVICE_ACCOUNT_KEY_FILE !== values.GOOGLE_SERVICE_ACCOUNT_KEY_FILE) await dropKey(ctx, values.GOOGLE_SERVICE_ACCOUNT_KEY_FILE);
    };
    if (method === "1") {
      result = await gcloudSetup(ctx, values, (credential) => checkGoogle(Object.fromEntries(Object.entries(credential).filter(([, v]) => v !== null)) as Values, ctx));
      // Only a changed credential leaves something to clean up.
      if ("GOOGLE_SERVICE_ACCOUNT_KEY_FILE" in result.changes) result = { ...result, after: replaced(result.changes) };
    } else if (method === "2") {
      const key = (await ctx.prompt.ask("Path to the service account key file (keep it outside the repository): ")).trim();
      if (key) {
        const path = userPath(ctx, key);
        result = accept({ GOOGLE_SERVICE_ACCOUNT_KEY_FILE: path, GOOGLE_OAUTH_TOKEN_FILE: null, GOOGLE_IMPERSONATE_SERVICE_ACCOUNT: null }, await checkGoogle({ GOOGLE_SERVICE_ACCOUNT_KEY_FILE: path }, ctx));
        if (!result.problems.length) result = { ...result, after: replaced(result.changes) };
      }
    } else if (method === "3") {
      result = await oauthSignIn(values, ctx);
    }
    if (result.problems.length) return result;
    const merchant = (await ctx.prompt.ask("Merchant Center account ID (empty to keep): ")).trim();
    if (merchant && !/^\d+$/.test(merchant)) return { ...result, problems: ["The Merchant Center account ID is a number."] };
    return { ...result, changes: { ...result.changes, ...(merchant ? { GOOGLE_MERCHANT_ACCOUNT_ID: merchant } : {}) } };
  },
  async logout(values, ctx) {
    await dropSignIn(ctx, values.GOOGLE_OAUTH_TOKEN_FILE);
    await dropKey(ctx, values.GOOGLE_SERVICE_ACCOUNT_KEY_FILE);
  },
};

// ---- Yandex

const checkWebmaster = (token: string, ctx: AuthContext) => probe(ctx, "Yandex Webmaster", "https://api.webmaster.yandex.net/v4/user", { headers: { authorization: `OAuth ${token}` } });
const checkMetrica = (token: string, ctx: AuthContext) => probe(ctx, "Yandex Metrica", "https://api-metrika.yandex.net/management/v1/counters", { headers: { authorization: `OAuth ${token}` } });

const yandex: Service = {
  title: "Yandex (Webmaster, Metrica)",
  names: ["YANDEX_WEBMASTER_TOKEN", "YANDEX_METRICA_TOKEN", "YANDEX_METRICA_COUNTER_ID"],
  async check(values, ctx) {
    const checks: Check[] = [];
    if (values.YANDEX_WEBMASTER_TOKEN) checks.push(await checkWebmaster(values.YANDEX_WEBMASTER_TOKEN, ctx));
    if (values.YANDEX_METRICA_TOKEN) checks.push(await checkMetrica(values.YANDEX_METRICA_TOKEN, ctx));
    if (!checks.length) return missing;
    const worst = checks.find((c) => !usable(c)) ?? checks[0]!;
    return { state: worst.state, detail: checks.map((c) => c.detail).join("; ") };
  },
  async login(_values, ctx) {
    ctx.prompt.say("With your own Yandex OAuth app (https://oauth.yandex.com) you can sign in with a short code. Without one, paste tokens.");
    const clientId = (await ctx.prompt.ask("Client ID of the app (empty to paste tokens): ")).trim();
    let webmaster: string;
    let metrica: string;
    if (clientId) {
      const clientSecret = (await ctx.prompt.secret("Client secret of the app: ")).trim();
      const { accessToken, expiresInSeconds } = await yandexDeviceLogin({
        clientId,
        clientSecret,
        fetchImpl: ctx.fetchImpl,
        sleep: ctx.sleep,
        show: (code, url) => ctx.prompt.say(`Open ${url} and enter the code ${code}. Waiting...`),
      });
      if (expiresInSeconds) ctx.prompt.say(`The token is valid for about ${Math.round(expiresInSeconds / 86_400)} days.`);
      webmaster = metrica = accessToken;
    } else {
      webmaster = (await ctx.prompt.secret("Webmaster token (empty to keep): ")).trim();
      metrica = (await ctx.prompt.secret("Metrica token (empty to keep): ")).trim();
    }
    const changes: Changes = {};
    const problems: string[] = [];
    if (webmaster) {
      const check = await checkWebmaster(webmaster, ctx);
      if (usable(check)) changes.YANDEX_WEBMASTER_TOKEN = webmaster;
      else problems.push(check.detail);
    }
    if (metrica) {
      const check = await checkMetrica(metrica, ctx);
      if (usable(check)) {
        changes.YANDEX_METRICA_TOKEN = metrica;
        const counter = (await ctx.prompt.ask("Metrica counter ID (empty to keep): ")).trim();
        if (counter && /^\d+$/.test(counter)) changes.YANDEX_METRICA_COUNTER_ID = counter;
      } else problems.push(check.detail);
    }
    return { changes, problems };
  },
};

// ---- keys, crawl signature, crawler settings

const bing = keyService("Bing Webmaster", "BING_WEBMASTER_API_KEY", "Bing Webmaster Tools, Settings, API access.", (key, ctx) =>
  probe(ctx, "Bing Webmaster", `https://ssl.bing.com/webmaster/api.svc/json/GetUserSites?${new URLSearchParams({ apikey: key })}`));

const pagespeed = keyService("PageSpeed Insights", "PAGESPEED_API_KEY", "Google Cloud, APIs & Services, Credentials: an API key with the PageSpeed Insights API.", async () => ({
  state: "unverified",
  detail: "set; checked on the first PageSpeed run",
}));

const crux = keyService("Chrome UX Report", "CRUX_API_KEY", "Google Cloud, APIs & Services, Credentials: an API key with the Chrome UX Report API.", (key, ctx) =>
  probe(ctx, "CrUX API", `https://chromeuxreport.googleapis.com/v1/records:queryRecord?${new URLSearchParams({ key })}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ origin: "https://example.com" }) }, true));

// Same rules as the crawler (mcp-servers/crawl/src/crawl_server/signature.py).
function checkSignature(values: Values): Check {
  const host = values.AWESOME_SEO_CRAWL_SIGNATURE_HOST;
  const input = values.AWESOME_SEO_CRAWL_SIGNATURE_INPUT;
  const signature = values.AWESOME_SEO_CRAWL_SIGNATURE;
  if (!host && !input && !signature) return missing;
  const invalid = (detail: string): Check => ({ state: "invalid", detail });
  if (!host || !input || !signature) return invalid("needs the host, the Signature-Input value and the Signature value");
  if (![input, signature].every((v) => /^[\x20-\x7e]+$/.test(v))) return invalid("a value has characters that are not allowed in a header");
  if (!input.includes("keyid=") || signature.includes("keyid=")) return invalid("the two values look swapped or incomplete");
  const expires = Number(input.match(/expires=(\d+)/)?.[1] ?? 0) * 1000;
  if (expires && expires <= Date.now()) return { state: "expired", detail: "expired; create a new one in the Shopify admin" };
  return { state: "ok", detail: `for ${host}${expires ? `, ends ${new Date(expires).toISOString().slice(0, 10)}` : ""}` };
}

const shopify: Service = {
  title: "Shopify crawl signature (your own store)",
  names: ["AWESOME_SEO_CRAWL_SIGNATURE_HOST", "AWESOME_SEO_CRAWL_SIGNATURE_INPUT", "AWESOME_SEO_CRAWL_SIGNATURE"],
  check: async (values) => checkSignature(values),
  async login(_values, ctx) {
    ctx.prompt.say("Shopify admin, Online Store, Preferences, Crawler access: create a signature for your domain.");
    const host = (await ctx.prompt.ask("Host it was created for, e.g. www.example.com (empty to keep): ")).trim().toLowerCase();
    if (!host) return nothing;
    const changes = {
      AWESOME_SEO_CRAWL_SIGNATURE_HOST: host,
      AWESOME_SEO_CRAWL_SIGNATURE_INPUT: (await ctx.prompt.secret("Signature-Input value: ")).trim(),
      AWESOME_SEO_CRAWL_SIGNATURE: (await ctx.prompt.secret("Signature value: ")).trim(),
    };
    return accept(changes, checkSignature(changes));
  },
};

function checkCrawler(values: Values, ctx: AuthContext): Check {
  const contact = values.AWESOME_SEO_CONTACT_URL;
  const chrome = values.CHROME_PATH;
  if (!contact && !chrome) return missing;
  if (contact && !/^(https?:\/\/|mailto:)\S+$/.test(contact)) return { state: "invalid", detail: "the contact URL is not an http(s) or mailto address" };
  if (chrome && !existsSync(userPath(ctx, chrome))) return { state: "invalid", detail: "the Chrome path does not exist" };
  return { state: "ok", detail: [contact && "contact URL set", chrome && "Chrome path set"].filter(Boolean).join(", ") };
}

const crawler: Service = {
  title: "Crawler settings (contact URL, Chrome path)",
  names: ["AWESOME_SEO_CONTACT_URL", "CHROME_PATH"],
  check: async (values, ctx) => checkCrawler(values, ctx),
  async login(_values, ctx) {
    const contact = (await ctx.prompt.ask("Contact URL sent in the crawler's User-Agent (empty to keep): ")).trim();
    const chrome = (await ctx.prompt.ask("Path to Chrome or Chromium (empty to keep): ")).trim();
    const changes: Changes = { ...(contact ? { AWESOME_SEO_CONTACT_URL: contact } : {}), ...(chrome ? { CHROME_PATH: userPath(ctx, chrome) } : {}) };
    return Object.keys(changes).length ? accept(changes, checkCrawler(changes as Values, ctx)) : nothing;
  },
};

const SERVICES: Record<string, Service> = { google, yandex, bing, pagespeed, crux, shopify, crawler };
export const AUTH_SERVICES = Object.keys(SERVICES);

function service(name: string): Service {
  const found = Object.hasOwn(SERVICES, name) ? SERVICES[name] : undefined;
  if (!found) throw new Error(`Unknown service "${name}". One of: ${AUTH_SERVICES.join(", ")}.`);
  return found;
}

const RELOAD = "Run /reload-plugins in Claude Code so the servers read the change.";

export async function authStatus(ctx: AuthContext): Promise<{ service: string; check: Check }[]> {
  const values = settings(ctx);
  return Promise.all(AUTH_SERVICES.map(async (name) => ({ service: name, check: await service(name).check(values, ctx) })));
}

// True when something was saved.
export async function authLogin(ctx: AuthContext, name: string): Promise<boolean> {
  const { changes, problems, after } = await service(name).login(settings(ctx), ctx);
  for (const problem of problems) ctx.prompt.say(`Not saved: ${problem}`);
  if (!Object.keys(changes).length) {
    if (!problems.length) ctx.prompt.say("Nothing changed.");
    return false;
  }
  const first = !existsSync(ctx.envFile);
  updateEnvFile(ctx.envFile, changes);
  const hidden = first ? SERVER_ENV_NAMES.filter((n) => ctx.env[n] && !(n in changes)) : [];
  if (hidden.length) ctx.prompt.say(`This project now reads ${ctx.envFile} only. Set in your shell but not there: ${hidden.join(", ")}. Run "auth login" for them, or add them to the file.`);
  await after?.();
  const check = await service(name).check(settings(ctx), ctx);
  ctx.prompt.say(`Saved to ${ctx.envFile}. ${service(name).title}: ${check.state} (${check.detail}). ${RELOAD}`);
  return true;
}

export async function authLogout(ctx: AuthContext, name: string): Promise<void> {
  const target = service(name);
  await target.logout?.(settings(ctx), ctx);
  updateEnvFile(ctx.envFile, Object.fromEntries(target.names.map((n) => [n, null])));
  ctx.prompt.say(`${target.title}: removed from ${ctx.envFile}. Key files you made yourself are not deleted. ${RELOAD}`);
}

// Walks every service; safe to run again at any time.
export async function authSetup(ctx: AuthContext): Promise<void> {
  for (const name of AUTH_SERVICES) {
    const target = service(name);
    const check = await target.check(settings(ctx), ctx);
    ctx.prompt.say(`\n${target.title}: ${check.state} (${check.detail})`);
    const answer = (await ctx.prompt.ask("r = set or replace, d = remove, Enter = leave: ")).trim().toLowerCase();
    try {
      if (answer === "r") await authLogin(ctx, name);
      else if (answer === "d") await authLogout(ctx, name);
    } catch (err) {
      ctx.prompt.say(`Error: ${(err as Error).message}`); // one failed service does not end the walk
    }
  }
}
