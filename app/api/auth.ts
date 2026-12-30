import type { NextRequest } from "next/server";
import { getServerSideConfig, validAccessCode } from "../config/server";
import { ACCESS_CODE_PREFIX, ModelProvider } from "../constant";

type Provider = ModelProvider | "azure";
type Config = ReturnType<typeof getServerSideConfig>;
type Credentials =
  | { error: true; msg: string; status: 401 | 503 }
  | { error: false; token: string; system: boolean };

function keyForProvider(provider: Provider, config: Config) {
  switch (provider) {
    case ModelProvider.GPT:
      return config.apiKey;
    case "azure":
      return config.azureApiKey;
    case ModelProvider.Stability:
      return config.stabilityApiKey;
    case ModelProvider.GeminiPro:
      return config.googleApiKey;
    case ModelProvider.Claude:
      return config.anthropicApiKey;
    case ModelProvider.Doubao:
      return config.bytedanceApiKey;
    case ModelProvider.Ernie:
      return config.baiduSecretKey && config.baiduApiKey;
    case ModelProvider.Hunyuan:
      return config.tencentSecretId && config.tencentSecretKey;
    case ModelProvider.Qwen:
      return config.alibabaApiKey;
    case ModelProvider.Moonshot:
      return config.moonshotApiKey;
    case ModelProvider.Iflytek:
      return config.iflytekApiKey && config.iflytekApiSecret
        ? config.iflytekApiKey + ":" + config.iflytekApiSecret
        : undefined;
    case ModelProvider.DeepSeek:
      return config.deepseekApiKey;
    case ModelProvider.XAI:
      return config.xaiApiKey;
    case ModelProvider.ChatGLM:
      return config.chatglmApiKey;
    case ModelProvider.SiliconFlow:
      return config.siliconFlowApiKey;
    case ModelProvider["302.AI"]:
      return config.ai302ApiKey;
    default:
      return undefined;
  }
}

// Keep the success value inside the provider. Only errors may be serialized.
export function resolveCredential(
  req: NextRequest,
  provider: Provider,
): Credentials {
  const config = getServerSideConfig();
  const denied = { error: true, msg: "Unauthorized", status: 401 } as const;
  const authorization = req.headers.get("authorization")?.trim() ?? "";
  const nativeHeader =
    provider === "azure"
      ? "api-key"
      : provider === ModelProvider.GeminiPro
        ? "x-goog-api-key"
        : provider === ModelProvider.Claude
          ? "x-api-key"
          : undefined;
  const native = nativeHeader ? req.headers.get(nativeHeader)?.trim() : "";
  const bearer = /^Bearer +([^\r\n,]+)$/i.exec(authorization)?.[1] ?? "";
  if ((authorization && !bearer) || (native && bearer)) return denied;

  const access = bearer.startsWith(ACCESS_CODE_PREFIX);
  const userKey = native || (access ? "" : bearer);
  if (userKey) {
    // These two integrations sign with server credentials, even for BYOK.
    if (
      config.hideUserApiKey ||
      provider === ModelProvider.Ernie ||
      provider === ModelProvider.Hunyuan ||
      /[\s,]/.test(userKey)
    )
      return denied;
    return { error: false, token: userKey, system: false };
  }

  // Missing or blank CODE must never turn this into a public paid endpoint.
  if (!access || !validAccessCode(bearer.slice(ACCESS_CODE_PREFIX.length))) {
    return denied;
  }
  const token = keyForProvider(provider, config);
  if (!token) {
    return { error: true, msg: "Provider is not configured", status: 503 };
  }
  return { error: false, token, system: true };
}
