/** @jest-environment node */

import { jest } from "@jest/globals";
import { NextRequest } from "next/server";

const fakeKey = "local-test-server-credential";
const fakeCode = "local-test-passphrase";
const valid = "Bearer nk-" + fakeCode;
const baseEnv = process.env;
const fetchMock = jest.mocked(global.fetch);
const chat = "openai/v1/chat/completions";

beforeEach(() => {
  jest.resetModules();
  process.env = {
    NODE_ENV: "test",
    CODE: " , " + fakeCode + ", ",
    OPENAI_API_KEY: " , " + fakeKey + ", ",
  };
  fetchMock.mockReset().mockImplementation(
    async () =>
      new Response("data: ok\n\n", {
        headers: {
          "Content-Type": "text/event-stream",
          "Set-Cookie": "private=ignored",
          "X-Debug": fakeKey,
        },
      }),
  );
});

afterEach(() => {
  process.env = baseEnv;
  jest.restoreAllMocks();
});

async function invoke(
  route = chat,
  authorization = valid,
  extra: Record<string, string> = {},
  method = "POST",
) {
  const [provider, ...path] = route.split("/");
  const { POST } = await import("../app/api/[provider]/[...path]/route");
  const req = new NextRequest(
    "https://chat.example.test/api/" + route + "?ignored=1",
    {
      method,
      headers: { authorization, ...extra },
      body:
        method === "POST"
          ? JSON.stringify({ model: "gpt-4o-mini" })
          : undefined,
    },
  );
  const result = await POST(req, {
    params: Promise.resolve({ provider, path }),
  });
  expect(req.headers.get("authorization")).toBe(authorization);
  return result;
}

test.each(["unknown", "proxy"])(
  "unregistered provider %s cannot make a request",
  async (provider) => {
    expect((await invoke(provider + "/v1/chat/completions")).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  },
);

test("caller routing overrides, unlisted paths and wrong methods are rejected", async () => {
  expect(
    (await invoke(chat, valid, { "X-Base-URL": "https://unused.invalid" }))
      .status,
  ).toBe(404);
  expect((await invoke("openai/unsupported")).status).toBe(403);
  expect((await invoke(chat, valid, {}, "GET")).status).toBe(405);
  expect(
    (await invoke("openai/dashboard/billing/subscription", valid, {}, "GET"))
      .status,
  ).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each([
  "",
  "Bearer nk-",
  "Bearer nk-wrong",
  "Basic invalid",
  "Bearer nk-one, Bearer nk-two",
])("invalid access credentials fail locally (%s)", async (header) => {
  expect((await invoke(chat, header)).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("empty CODE cannot make a paid server public", async () => {
  process.env.CODE = " , ";
  expect((await invoke()).status).toBe(401);
  expect((await invoke(chat, "")).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("a missing server key never forwards the access code", async () => {
  delete process.env.OPENAI_API_KEY;
  expect((await invoke()).status).toBe(503);
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each(["302ai", "azure", "google", "deepseek", "baidu", "stability"])(
  "%s cannot borrow the OpenAI key",
  async (provider) => {
    expect((await invoke(provider + "/v1/chat/completions")).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  },
);

test("a server-defined OpenAI relay cannot receive the key", async () => {
  process.env.BASE_URL = "https://unused.invalid";
  expect((await invoke()).status).toBe(503);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("the official API receives only the correct credential and streams content", async () => {
  const response = await invoke(chat, valid, {
    "X-Other": "ignored",
    cookie: "private",
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe("https://api.openai.com/v1/chat/completions");
  expect(options).toMatchObject({
    method: "POST",
    redirect: "error",
    cache: "no-store",
  });
  expect(Object.fromEntries(new Headers(options?.headers))).toEqual({
    authorization: "Bearer " + fakeKey,
    "content-type": "application/json",
  });
  expect(response.headers.get("content-type")).toBe("text/event-stream");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.has("set-cookie")).toBe(false);
  expect(response.headers.has("x-debug")).toBe(false);
  expect(await response.text()).toBe("data: ok\n\n");
});

test("a personal key cannot select a server credential", async () => {
  expect((await invoke(chat, "Bearer personal-test-key")).status).toBe(200);
  const [, options] = fetchMock.mock.calls[0];
  expect(new Headers(options?.headers).get("authorization")).toBe(
    "Bearer personal-test-key",
  );
  process.env.HIDE_USER_API_KEY = "1";
  expect((await invoke(chat, "Bearer personal-test-key")).status).toBe(401);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("error text, logs and public configuration never contain credentials", async () => {
  const probes = (["log", "debug", "info", "warn", "error"] as const).map(
    (level) => jest.spyOn(console, level).mockImplementation(() => {}),
  );
  fetchMock.mockResolvedValueOnce(new Response(fakeKey, { status: 401 }));
  fetchMock.mockRejectedValueOnce(new Error(fakeKey + " " + fakeCode));
  const { GET } = await import("../app/api/config/route");
  const config = await (await GET()).text();
  expect(JSON.parse(config).needCode).toBe(true);
  const rejected = await invoke();
  const failure = await invoke();
  expect(rejected.status).toBe(401);
  expect(failure.status).toBe(502);
  const publicOutput = [
    config,
    await rejected.text(),
    await failure.text(),
    JSON.stringify(probes.map((p) => p.mock.calls)),
  ].join("");
  expect(publicOutput).not.toContain(fakeKey);
  expect(publicOutput).not.toContain(fakeCode);
});

test("configured Azure uses only the Azure credential and a pinned HTTPS host", async () => {
  process.env.AZURE_API_KEY = "test-azure-only";
  process.env.AZURE_API_VERSION = "2024-10-21";
  process.env.AZURE_URL = "https://demo.openai.azure.com/openai";
  const route = "azure/deployments/mini/chat/completions";
  expect((await invoke(route)).status).toBe(200);
  const [target, options] = fetchMock.mock.calls[0];
  expect(target).toBe(
    "https://demo.openai.azure.com/openai/deployments/mini/chat/completions?api-version=2024-10-21",
  );
  const headers = new Headers(options?.headers);
  expect(headers.get("api-key")).toBe("test-azure-only");
  expect(headers.has("authorization")).toBe(false);
  process.env.AZURE_URL = "https://unused.invalid/";
  expect((await invoke(route)).status).toBe(403);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("a native provider key and access code cannot be mixed", async () => {
  process.env.GOOGLE_API_KEY = "test-google-only";
  const route = "google/v1/models/demo:generateContent";
  expect(
    (await invoke(route, valid, { "x-goog-api-key": "sample" })).status,
  ).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
  expect((await invoke(route)).status).toBe(200);
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe(
    "https://generativelanguage.googleapis.com/v1/models/demo:generateContent",
  );
  const headers = new Headers(options?.headers);
  expect(headers.get("x-goog-api-key")).toBe("test-google-only");
  expect(headers.has("authorization")).toBe(false);
});

test("sync requests never log authorization headers or follow redirects", async () => {
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  const { GET } = await import("../app/api/upstash/[action]/[...key]/route");
  const req = new NextRequest(
    "https://chat.example.test/api/upstash/get/file?endpoint=https://example.upstash.io",
    {
      headers: { authorization: "Bearer test-sync-only" },
    },
  );
  const response = await GET(req, {
    params: Promise.resolve({ action: "get", key: ["file"] }),
  });
  expect(response.status).toBe(200);
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe("https://example.upstash.io/get/file");
  expect(options?.redirect).toBe("error");
  expect(new Headers(options?.headers).get("authorization")).toBe(
    "Bearer test-sync-only",
  );
  expect(log).not.toHaveBeenCalled();
});
