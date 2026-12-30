import { NextRequest, NextResponse } from "next/server";
import { getServerSideConfig } from "../config/server";
import {
  ModelProvider,
  OPENAI_BASE_URL,
  OpenaiPath,
  ServiceProvider,
} from "../constant";
import { getModelProvider, isModelNotavailableInServer } from "../utils/model";
import { resolveCredential } from "./auth";

const endpoints = new Map<string, string>([
  [OpenaiPath.ChatPath, "POST"],
  [OpenaiPath.SpeechPath, "POST"],
  [OpenaiPath.ImagePath, "POST"],
  [OpenaiPath.ListModelPath, "GET"],
  [OpenaiPath.UsagePath, "GET"],
  [OpenaiPath.SubsPath, "GET"],
]);

function fail(status: number, msg: string) {
  return NextResponse.json(
    { error: true, msg },
    {
      status,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}

type Config = ReturnType<typeof getServerSideConfig>;

function azureEndpoint(req: NextRequest, path: string, config: Config) {
  const match =
    /^deployments\/([\w.-]+)\/(chat\/completions|images\/generations)$/.exec(
      path,
    );
  if (!config.azureUrl || !match || req.method !== "POST") return;
  const url = new URL(config.azureUrl);
  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".openai.azure.com") ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    return;

  let deployment = match[1];
  const configured = url.pathname.split("/deployments/")[1]?.split("/")[0];
  // Keep the configured Azure deployment alias when using a model mapping.
  if (
    configured &&
    config.customModels
      .split(",")
      .some(
        (entry) =>
          !entry.startsWith("-") &&
          !entry.includes("=") &&
          entry.includes(deployment) &&
          getModelProvider(entry)[1] === "azure",
      )
  )
    deployment = configured;
  const version =
    req.nextUrl.searchParams.get("api-version") || config.azureApiVersion;
  if (
    !version ||
    !/^[a-zA-Z0-9.-]+$/.test(version) ||
    !/^[\w-][\w.-]*$/.test(deployment)
  )
    return;
  url.pathname = "/openai/deployments/" + deployment + "/" + match[2];
  url.searchParams.set("api-version", version);
  return url;
}

export async function requestOpenai(
  req: NextRequest,
  path: string,
  provider: "openai" | "azure",
) {
  const azure = provider === "azure";
  if (!azure && !endpoints.has(path)) return fail(403, "Unsupported endpoint");
  if (!azure && endpoints.get(path) !== req.method)
    return fail(405, "Unsupported method");

  const credential = resolveCredential(
    req,
    azure ? "azure" : ModelProvider.GPT,
  );
  if (credential.error) return fail(credential.status, credential.msg);
  const config = getServerSideConfig();

  // Only the canonical, allowlisted operation is used to construct the URL.
  // Never take the destination, redirects or outgoing headers from the caller.
  const target = azure
    ? azureEndpoint(req, path, config)
    : new URL("/" + path, OPENAI_BASE_URL);
  if (!target) return fail(403, "Unsupported endpoint");
  if (
    !azure &&
    (path === OpenaiPath.UsagePath || path === OpenaiPath.SubsPath)
  ) {
    if (config.hideBalanceQuery) return fail(403, "Balance query disabled");
    if (path === OpenaiPath.UsagePath) {
      for (const name of ["start_date", "end_date"]) {
        const value = req.nextUrl.searchParams.get(name);
        if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value))
          return fail(400, "Invalid date");
        target.searchParams.set(name, value);
      }
    }
  }
  if (
    !azure &&
    config.baseUrl &&
    config.baseUrl.replace(/\/+$/, "") !== OPENAI_BASE_URL
  ) {
    return fail(503, "Unsupported OpenAI endpoint configuration");
  }

  const headers = new Headers({ "Content-Type": "application/json" });
  if (azure) {
    headers.set("api-key", credential.token);
  } else {
    headers.set("Authorization", "Bearer " + credential.token);
    if (credential.system && config.openaiOrgId) {
      headers.set("OpenAI-Organization", config.openaiOrgId);
    }
  }

  let body: BodyInit | null = req.body;
  if (config.customModels && req.body) {
    try {
      const text = await req.text();
      const model = JSON.parse(text)?.model;
      if (typeof model !== "string" || !model)
        return fail(400, "Missing model");
      if (
        isModelNotavailableInServer(config.customModels, model, [
          azure ? ServiceProvider.Azure : ServiceProvider.OpenAI,
          model,
        ])
      )
        return fail(403, "Model not available");
      body = text;
    } catch {
      return fail(400, "Invalid request");
    }
  }

  const options: RequestInit & { duplex: "half" } = {
    method: req.method,
    headers,
    body,
    duplex: "half",
  };
  return fetchProvider(target.href, options);
}

// All provider requests use an isolated header set and reject redirects.
// Never pass cookies, debug headers or provider error text back to a browser.
export async function fetchProvider(url: string, options: RequestInit) {
  try {
    const target = new URL(url);
    if (target.protocol !== "https:" || target.username || target.password) {
      return fail(503, "Unsupported provider configuration");
    }
    const response = await fetch(target.href, {
      ...options,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(600_000),
    });
    if (!response.ok) {
      // Upstream errors may include credentials or sensitive request details.
      await response.body?.cancel();
      return fail(
        response.status >= 400 ? response.status : 502,
        "Provider rejected the request",
      );
    }

    const outgoing = new Headers({
      "Cache-Control": "private, no-store",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    });
    const type = response.headers.get("content-type");
    if (type) outgoing.set("Content-Type", type);
    return new Response(response.body, {
      status: response.status,
      headers: outgoing,
    });
  } catch {
    return fail(502, "Provider unavailable");
  }
}
