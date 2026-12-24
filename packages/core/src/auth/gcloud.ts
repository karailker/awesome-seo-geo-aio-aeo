// Sets Google up through the gcloud CLI instead of the Cloud console: APIs, service account, key file and API key.
// Where the organization forbids key files, the service account is impersonated with the gcloud sign-in instead.
// Every command that changes something is shown first and runs only after "y". Command output can hold a key or a
// token, so it is never printed, except the error text of a failed command.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnvFile } from "../env.js";
import type { AuthContext, Changes, Check } from "./flows.js";

export type Gcloud = (args: string[], options?: { interactive?: boolean }) => { status: number; stdout: string; stderr: string };

const APIS = ["searchconsole", "analyticsdata", "merchantapi", "pagespeedonline", "chromeuxreport", "iamcredentials", "apikeys"].map((n) => `${n}.googleapis.com`);
const ACCOUNT_ID = "awesome-seo"; // service account and API key
const KEYS_BLOCKED = /disableServiceAccountKeyCreation|Key creation is not allowed/i;
const NOT_READY = /has not been used|is disabled|SERVICE_DISABLED/i; // an API that was enabled moments ago
const INSTALL = "gcloud is not installed. Install it from https://cloud.google.com/sdk/docs/install, or choose another option.";

export const runGcloud: Gcloud = (args, options) => {
  // gcloud is a .cmd file on Windows and needs a shell there, so arguments are quoted and refused if they could break out.
  const windows = process.platform === "win32";
  if (windows && args.some((a) => /["%\r\n]/.test(a))) return { status: 1, stdout: "", stderr: "An argument has a character the Windows shell cannot take." };
  const result = spawnSync("gcloud", windows ? args.map((a) => `"${a}"`) : args, { encoding: "utf8", shell: windows, stdio: options?.interactive ? "inherit" : "pipe" });
  const notFound = (result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
  return { status: notFound ? 127 : (result.status ?? 1), stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};

class Declined extends Error {}

const errorText = (stderr: string) => stderr.trim().split("\n").slice(-4).join(" ");

function accountOf(keyFile: string | undefined): string | undefined {
  try {
    return keyFile ? (JSON.parse(readFileSync(keyFile, "utf8")) as { client_email?: string }).client_email : undefined;
  } catch {
    return undefined;
  }
}

export async function gcloudSetup(
  ctx: AuthContext,
  values: NodeJS.ProcessEnv,
  check: (credential: Changes) => Promise<Check>,
): Promise<{ changes: Changes; problems: string[] }> {
  const run = ctx.gcloud ?? runGcloud;
  const sleep = ctx.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  const yes = async (question: string) => (await ctx.prompt.ask(`${question} [y/N] `)).trim().toLowerCase() === "y";
  const step = async (what: string, args: string[], interactive = false) => {
    ctx.prompt.say(`\n${what}:\n  gcloud ${args.join(" ")}`);
    if (!(await yes("Run it?"))) throw new Declined();
    return run(args, { interactive });
  };
  const must = (result: { status: number; stderr: string }) => {
    if (result.status !== 0) throw new Error(`gcloud failed: ${errorText(result.stderr)}`);
  };
  const stop = (problem: string) => ({ changes: {}, problems: [problem] });

  try {
    const activeAccount = () => run(["auth", "list", "--filter=status:ACTIVE", "--format=value(account)"]);
    let listed = activeAccount();
    if (listed.status === 127) return stop(INSTALL);
    if (!listed.stdout.trim()) {
      await step("Sign in to gcloud", ["auth", "login"], true);
      listed = activeAccount();
    }
    const account = listed.stdout.trim();
    if (!account) return stop("gcloud has no signed-in account.");

    const current = run(["config", "get-value", "project"]).stdout.trim();
    const project = (await ctx.prompt.ask(`Google Cloud project ID${current ? ` (empty for ${current})` : ""}: `)).trim() || current;
    if (!/^[a-z0-9][a-z0-9.:-]{4,62}$/.test(project)) return stop('Give a project ID. A new one is made with "gcloud projects create <id>".');
    const inProject = `--project=${project}`;
    const email = `${ACCOUNT_ID}@${project}.iam.gserviceaccount.com`;

    // Running this again must not pile up keys or accounts. A working key of this account is kept, and one of
    // another account that already sees properties is offered: new accounts are not always accepted as users.
    const inUse = values.GOOGLE_SERVICE_ACCOUNT_KEY_FILE;
    const owner = accountOf(inUse);
    const working = owner ? await check({ GOOGLE_SERVICE_ACCOUNT_KEY_FILE: inUse! }) : null;
    let keep = working?.state === "ok" && owner === email;
    if (working?.state === "ok" && !keep && working.properties) {
      const answer = await ctx.prompt.ask(`The key in use (${owner}) already sees ${working.properties} Search Console properties. Keep it instead of making a new account? [Y/n] `);
      keep = answer.trim().toLowerCase() !== "n";
    }

    must(await step("Enable the APIs", ["services", "enable", ...APIS, inProject]));
    if (!keep && run(["iam", "service-accounts", "describe", email, inProject]).status !== 0) {
      must(await step("Create the service account", ["iam", "service-accounts", "create", ACCOUNT_ID, `--display-name=${ACCOUNT_ID}`, inProject]));
    }

    let credential: Changes = {};
    let keyFile = "";
    if (keep) {
      ctx.prompt.say(`The key in use works and is kept: ${inUse}`);
      // Written even when unchanged: it may come from the shell, which a new .env hides.
      credential = { GOOGLE_SERVICE_ACCOUNT_KEY_FILE: inUse!, GOOGLE_OAUTH_TOKEN_FILE: null, GOOGLE_IMPERSONATE_SERVICE_ACCOUNT: null };
    } else {
      mkdirSync(ctx.configDir, { recursive: true, mode: 0o700 });
      keyFile = join(ctx.configDir, `google-sa-${project.replace(/[^a-z0-9-]/g, "_")}-${Date.now()}.json`);
      const created = await step("Create a key file for it (kept outside the project)", ["iam", "service-accounts", "keys", "create", keyFile, `--iam-account=${email}`, inProject]);
      if (created.status === 0) {
        chmodSync(keyFile, 0o600);
        credential = { GOOGLE_SERVICE_ACCOUNT_KEY_FILE: keyFile, GOOGLE_OAUTH_TOKEN_FILE: null, GOOGLE_IMPERSONATE_SERVICE_ACCOUNT: null };
      } else {
        if (!KEYS_BLOCKED.test(created.stderr)) must(created);
        ctx.prompt.say("Your organization does not allow key files. The service account is used through your gcloud sign-in instead.");
        must(await step("Let your account act as the service account", ["iam", "service-accounts", "add-iam-policy-binding", email, `--member=user:${account}`, "--role=roles/iam.serviceAccountTokenCreator", inProject]));
        if (run(["auth", "application-default", "print-access-token"]).status !== 0) {
          must(await step("Sign in for applications (opens a browser)", ["auth", "application-default", "login"], true));
        }
        credential = { GOOGLE_IMPERSONATE_SERVICE_ACCOUNT: email, GOOGLE_SERVICE_ACCOUNT_KEY_FILE: null, GOOGLE_OAUTH_TOKEN_FILE: null };
      }
    }

    // Only the project's file counts: keys exported by the shell are not seen once the file exists.
    const saved = existsSync(ctx.envFile) ? parseEnvFile(readFileSync(ctx.envFile, "utf8")) : {};
    const apiKeys = await apiKeyChanges(saved, run, step, inProject, ctx.prompt.say, sleep);

    // A new key, role or API takes a while to work.
    let result: Check = keep ? { state: "ok", detail: "" } : await check(credential);
    for (let attempt = 0; attempt < 6 && result.state !== "ok"; attempt++) {
      ctx.prompt.say("Waiting for Google to apply the change...");
      await sleep(10_000);
      result = await check(credential);
    }
    if (result.state !== "ok") {
      const kept = credential.GOOGLE_SERVICE_ACCOUNT_KEY_FILE ? ` The key file is ${keyFile}; try option 2 with it in a few minutes.` : " Try again in a few minutes.";
      return stop(`${result.detail}.${kept}`);
    }
    if (!(keep && working?.properties)) {
      ctx.prompt.say(`\nStill to do by hand, so it can see your data: add ${email} as a user in Search Console (Settings, Users and permissions), in GA4 (Property access management, Viewer) and in Merchant Center (Users).`);
      ctx.prompt.say("If Google says the address cannot be found, a new account may not be accepted yet: try again in a few hours, or use an account that already works (option 2) or your own sign-in (option 3).");
    }
    return { changes: { ...credential, ...apiKeys }, problems: [] };
  } catch (err) {
    if (err instanceof Declined) {
      ctx.prompt.say("Stopped. No further command was run.");
      return { changes: {}, problems: [] };
    }
    return stop((err as Error).message);
  }
}

// One API key for PageSpeed and CrUX, restricted to the two. Keys that are already set are kept.
async function apiKeyChanges(
  saved: Record<string, string>,
  run: Gcloud,
  step: (what: string, args: string[]) => Promise<{ status: number; stderr: string }>,
  inProject: string,
  say: (line: string) => void,
  sleep: (ms: number) => Promise<unknown>,
): Promise<Changes> {
  if (saved.PAGESPEED_API_KEY && saved.CRUX_API_KEY) return {};
  const read = () => run(["services", "api-keys", "get-key-string", ACCOUNT_ID, "--location=global", inProject, "--format=value(keyString)"]);
  let key = read();
  if (key.status !== 0 || !key.stdout.trim()) {
    const create = ["services", "api-keys", "create", `--key-id=${ACCOUNT_ID}`, `--display-name=${ACCOUNT_ID}`, "--api-target=service=pagespeedonline.googleapis.com", "--api-target=service=chromeuxreport.googleapis.com", inProject];
    try {
      let made = await step("Create an API key for PageSpeed and CrUX", create);
      for (let attempt = 0; attempt < 6 && made.status !== 0 && NOT_READY.test(made.stderr); attempt++) {
        say("Waiting for Google to apply the change...");
        await sleep(10_000);
        made = run(create);
      }
      if (made.status !== 0) {
        // The Google connection is still worth saving.
        say(`No PageSpeed/CrUX API key was made: ${errorText(made.stderr)}`);
        return {};
      }
    } catch (err) {
      if (err instanceof Declined) return {};
      throw err;
    }
    key = read();
  }
  const value = key.stdout.trim();
  if (!value) {
    say(`The API key could not be read: ${errorText(key.stderr)}`);
    return {};
  }
  return { ...(saved.PAGESPEED_API_KEY ? {} : { PAGESPEED_API_KEY: value }), ...(saved.CRUX_API_KEY ? {} : { CRUX_API_KEY: value }) };
}
