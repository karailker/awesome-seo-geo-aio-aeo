import { describe, expect, it } from "vitest";
import { yandexDeviceLogin } from "./yandex.js";

const CODE = { device_code: "dc", user_code: "ab12", verification_url: "https://oauth.yandex.com/device", interval: 5, expires_in: 300 };

function fakeFetch(...answers: [number, unknown][]) {
  const calls: { url: string; body: string }[] = [];
  const impl = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body) });
    const [status, body] = answers.shift()!;
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { impl, calls };
}

const run = (impl: typeof fetch, shown: string[] = []) => {
  let clock = 0;
  return yandexDeviceLogin({ clientId: "cid", clientSecret: "secret", fetchImpl: impl, show: (code, url) => shown.push(`${code} ${url}`), now: () => clock, sleep: async (ms) => void (clock += ms) });
};

describe("yandexDeviceLogin", () => {
  it("shows the code and polls until the user has entered it", async () => {
    const { impl, calls } = fakeFetch([200, CODE], [400, { error: "authorization_pending" }], [200, { access_token: "tok", expires_in: 1000 }]);
    const shown: string[] = [];

    await expect(run(impl, shown)).resolves.toEqual({ accessToken: "tok", expiresInSeconds: 1000 });

    expect(shown).toEqual(["ab12 https://oauth.yandex.com/device"]);
    expect(calls.map((c) => c.url)).toEqual(["https://oauth.yandex.com/device/code", "https://oauth.yandex.com/token", "https://oauth.yandex.com/token"]);
    expect(calls[1]!.body).toContain("grant_type=device_code");
  });

  it("stops when the code expires", async () => {
    const pending: [number, unknown] = [400, { error: "authorization_pending" }];
    const { impl } = fakeFetch([200, { ...CODE, expires_in: 10 }], pending, pending, pending);

    await expect(run(impl)).rejects.toThrow(/expired/);
  });

  it("names Yandex's error code and never the client secret", async () => {
    const { impl } = fakeFetch([400, { error: "invalid_client", error_description: "secret" }]);

    const error = (await run(impl).catch((e: Error) => e)) as Error;

    expect(error.message).toContain("invalid_client");
    expect(error.message).not.toContain("secret");
  });
});
